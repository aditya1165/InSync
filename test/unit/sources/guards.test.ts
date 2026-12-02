// Whitelist and window guards (plan §8 step 3; S-3, FR-SRC-03, NFR-PR-01 with UD-17, UD-24, UD-26).
import { describe, expect, it } from 'vitest';
import {
  createWhitelist,
  createWindowGuard,
  guardGitHubPort,
  guardPortsForRun,
  guardSlackPort,
  MAX_LOOKBACK_DAYS,
  NOT_WHITELISTED_CODE,
  SourceGuardError,
  type WindowGuardInput,
} from '../../../server/sources/guards.ts';
import { SlackSourceError, type GitHubPort, type SlackPort } from '../../../server/sources/ports.ts';
import { CH, DAY, OWNER, REPO, ROOT, SOURCES, START, iso, permalink, ts } from './synthetic.ts';
import { makeTestbed } from './testbed.ts';

function spySlack(): { port: SlackPort; calls: string[] } {
  const calls: string[] = [];
  const page = { messages: [], nextCursor: null };
  return {
    calls,
    port: {
      readHistory: async (channelId) => (calls.push(`history:${channelId}`), page),
      readThread: async (channelId) => (calls.push(`thread:${channelId}`), page),
      getChannel: async (channelId) => (calls.push(`channel:${channelId}`), { id: channelId, name: 'x' }),
    },
  };
}

async function refusal(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => {
      throw new Error('expected a refusal');
    },
    (e: unknown) => e,
  );
}

describe('whitelist guard', () => {
  const whitelist = () => createWhitelist(SOURCES);

  it('knows the whitelisted channels, repo and workspace', () => {
    expect(whitelist().isChannelAllowed(CH.alpha)).toBe(true);
    expect(whitelist().isChannelAllowed(CH.closed)).toBe(false);
    expect(whitelist().isChannelAllowed('C0UNLISTED')).toBe(false);
    expect(whitelist().isRepoAllowed(OWNER, REPO)).toBe(true);
    expect(whitelist().isRepoAllowed(OWNER, 'other')).toBe(false);
    expect(whitelist().repo).toEqual({ owner: OWNER, repo: REPO });
    expect(whitelist().workspaceDomain).toBe(SOURCES.slack.workspaceDomain);
  });

  it('refuses a non-whitelisted channel with zero calls (S-3, FR-SRC-03)', async () => {
    const spy = spySlack();
    const slack = guardSlackPort(spy.port, whitelist());
    for (const call of [
      slack.readHistory(CH.closed, { oldest: ts(-DAY), latest: ts(0) }, null),
      slack.readThread(CH.closed, ts(ROOT.hidden), null),
      slack.getChannel(CH.closed),
    ]) {
      const error = await refusal(call);
      expect(error).toBeInstanceOf(SlackSourceError);
      expect(error).toMatchObject({ kind: 'channel_or_access', code: NOT_WHITELISTED_CODE });
    }
    expect(spy.calls).toEqual([]);
    await slack.readThread(CH.alpha, ts(ROOT.recent), null);
    expect(spy.calls).toEqual([`thread:${CH.alpha}`]);
  });

  it('the fixture sources never call Slack for a non-whitelisted channel', async () => {
    const { slack, control } = makeTestbed();
    await refusal(slack.readThread(CH.closed, ts(ROOT.hidden), null));
    expect(control.counters.count('slack')).toBe(0);
  });

  it('refuses a non-whitelisted repo before creating its port (zero calls)', () => {
    let created = 0;
    const create = () => {
      created += 1;
      return {} as GitHubPort;
    };
    expect(() => guardGitHubPort({ owner: OWNER, repo: 'other' }, whitelist(), create)).toThrow(SourceGuardError);
    expect(created).toBe(0);
    guardGitHubPort({ owner: OWNER, repo: REPO }, whitelist(), create);
    expect(created).toBe(1);
  });
});

describe('window guard', () => {
  const since = iso(-14 * DAY);
  const base: WindowGuardInput = {
    window: { since, upperBound: START },
    lookbackDays: 30,
    get whitelist() {
      return createWhitelist(SOURCES);
    },
    knownThreads: [{ channelId: CH.alpha, rootTs: ts(ROOT.ancient) }],
    trackedPrs: [13],
  };
  const sinceOffset = -14 * DAY;

  it('allows history reads from the lookback start to the upper bound, in whitelisted channels only', () => {
    const guard = createWindowGuard(base);
    expect(guard.allowsHistory(CH.alpha, { oldest: ts(sinceOffset), latest: ts(0) })).toBe(true);
    expect(guard.allowsHistory(CH.alpha, { oldest: ts(sinceOffset - 30 * DAY), latest: ts(0) })).toBe(true);
    expect(guard.allowsHistory(CH.alpha, { oldest: ts(sinceOffset - 30 * DAY - 1), latest: ts(0) })).toBe(false);
    expect(guard.allowsHistory(CH.alpha, { oldest: ts(sinceOffset), latest: ts(1) })).toBe(false);
    expect(guard.allowsHistory(CH.closed, { oldest: ts(sinceOffset), latest: ts(0) })).toBe(false);
  });

  it('caps the lookback at 30 days whatever the config says (UD-17)', () => {
    expect(MAX_LOOKBACK_DAYS).toBe(30);
    const guard = createWindowGuard({ ...base, lookbackDays: 45 });
    expect(guard.allowsHistory(CH.alpha, { oldest: ts(sinceOffset - 31 * DAY), latest: ts(0) })).toBe(false);
    expect(guard.allowsThread(CH.alpha, ts(sinceOffset - 31 * DAY))).toBe(false);
  });

  it('allows a thread read for window and lookback roots in whitelisted channels', () => {
    const guard = createWindowGuard(base);
    expect(guard.allowsThread(CH.alpha, ts(ROOT.recent))).toBe(true);
    expect(guard.allowsThread(CH.alpha, ts(ROOT.oldReply))).toBe(true);
    expect(guard.allowsThread(CH.alpha, ts(sinceOffset - 31 * DAY))).toBe(false);
    expect(guard.allowsThread(CH.closed, ts(ROOT.hidden))).toBe(false);
  });

  it('allows a known decision thread outside the lookback, if whitelisted', () => {
    const guard = createWindowGuard({ ...base, knownThreads: [...base.knownThreads, { channelId: CH.closed, rootTs: ts(ROOT.hidden) }] });
    expect(guard.allowsThread(CH.alpha, ts(ROOT.ancient))).toBe(true);
    expect(guard.allowsThread(CH.closed, ts(ROOT.hidden))).toBe(false);
  });

  it('allows a thread a candidate PR references, only if allowlisted (UD-17)', () => {
    const guard = createWindowGuard(base);
    const old = ts(-50 * DAY);
    expect(guard.allowsThread(CH.beta, old)).toBe(false);
    // Only a candidate PR's references count.
    guard.admitReferencedThreads(10, [{ channelId: CH.beta, rootTs: old }]);
    expect(guard.allowsThread(CH.beta, old)).toBe(false);
    guard.admitCandidatePulls([{ number: 10, updatedAt: iso(-1 * DAY) }]);
    guard.admitReferencedThreads(10, [
      { channelId: CH.beta, rootTs: old },
      { channelId: CH.closed, rootTs: ts(ROOT.hidden) },
    ]);
    expect(guard.allowsThread(CH.beta, old)).toBe(true);
    expect(guard.allowsThread(CH.closed, ts(ROOT.hidden))).toBe(false);
  });

  it('allows PR reads for candidates and tracked PRs (UD-24, UD-26); listings never start before the window', () => {
    const guard = createWindowGuard(base);
    expect(guard.allowsPullListing(since)).toBe(true);
    expect(guard.allowsPullListing(iso(-15 * DAY))).toBe(false);
    expect(guard.allowsPull(10)).toBe(false);
    guard.admitCandidatePulls([
      { number: 10, updatedAt: iso(-1 * DAY) },
      { number: 11, updatedAt: iso(-3 * DAY) },
    ]);
    expect(guard.allowsPull(10)).toBe(true);
    expect(guard.allowsPull(13)).toBe(true);
    expect(guard.allowsPull(12)).toBe(false);
  });

  it('outside a run (an evidence re-fetch) only known threads and tracked PRs are readable', () => {
    const guard = createWindowGuard({ ...base, window: null });
    expect(guard.allowsThread(CH.alpha, ts(ROOT.ancient))).toBe(true);
    expect(guard.allowsThread(CH.alpha, ts(ROOT.recent))).toBe(false);
    expect(guard.allowsHistory(CH.alpha, { oldest: ts(-DAY), latest: ts(0) })).toBe(false);
    expect(guard.allowsPullListing(since)).toBe(false);
    expect(guard.allowsPull(13)).toBe(true);
    expect(guard.allowsPull(10)).toBe(false);
  });
});

describe('ports guarded for a run', () => {
  const since = iso(-14 * DAY);

  function runPorts(trackedPrs: number[] = []) {
    const bed = makeTestbed();
    const whitelist = createWhitelist(SOURCES);
    const guard = createWindowGuard({ window: { since, upperBound: START }, lookbackDays: 30, whitelist, knownThreads: [], trackedPrs });
    return { bed, guard, ports: guardPortsForRun({ slack: bed.slack, github: bed.github }, guard, whitelist) };
  }

  it('refuses an out-of-window read with zero calls', async () => {
    const { bed, ports } = runPorts();
    expect(await refusal(ports.slack.readThread(CH.alpha, ts(ROOT.ancient), null))).toBeInstanceOf(SourceGuardError);
    expect(await refusal(ports.slack.readHistory(CH.alpha, { oldest: ts(-60 * DAY), latest: ts(0) }, null))).toBeInstanceOf(SourceGuardError);
    expect(await refusal(ports.github.getPull(13))).toBeInstanceOf(SourceGuardError);
    expect(await refusal(ports.github.listPullsUpdatedSince(iso(-20 * DAY)))).toBeInstanceOf(SourceGuardError);
    expect(bed.control.counters.count('slack')).toBe(0);
    expect(bed.control.counters.count('github')).toBe(0);
  });

  it('the window listing admits its PRs, and a candidate admits the allowlisted threads it links', async () => {
    const { ports, guard } = runPorts();
    const listed = await ports.github.listPullsUpdatedSince(since);
    expect(listed.map((p) => p.number)).toEqual([10, 11, 12]);
    expect(guard.allowsPull(10)).toBe(true);
    await ports.github.getPull(10);
    // PR 10's body links RECENT (a window root anyway) and a non-allowlisted thread, which stays refused.
    expect(guard.allowsThread(CH.closed, ts(ROOT.hidden))).toBe(false);
    await expect(ports.slack.readThread(CH.alpha, ts(ROOT.recent), null)).resolves.toBeTruthy();
  });

  it('a tracked PR is re-read outside the window (UD-24)', async () => {
    const { ports } = runPorts([13]);
    await expect(ports.github.getPull(13)).resolves.toMatchObject({ number: 13 });
    await expect(ports.github.listPullFiles(13)).resolves.toBeTruthy();
  });

  it('referenced threads come from the title and body permalinks', async () => {
    const bed = makeTestbed();
    const whitelist = createWhitelist(SOURCES);
    const guard = createWindowGuard({ window: { since, upperBound: START }, lookbackDays: 30, whitelist, knownThreads: [], trackedPrs: [] });
    const ports = guardPortsForRun({ slack: bed.slack, github: bed.github }, guard, whitelist);
    bed.control.timeline.editPrBody({ number: 10, body: `See ${permalink(CH.beta, ts(-50 * DAY))}` });
    await ports.github.listPullsUpdatedSince(since);
    expect(guard.allowsThread(CH.beta, ts(-50 * DAY))).toBe(false);
    await ports.github.getPull(10);
    expect(guard.allowsThread(CH.beta, ts(-50 * DAY))).toBe(true);
  });
});
