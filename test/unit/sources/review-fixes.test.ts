// Regression tests for the WP1 independent review (items 1–9), written before their fixes.
import { describe, expect, it } from 'vitest';
import { lineRangeDigest } from '../../../server/sources/digests.ts';
import { createPageBudget, extractReferencedThreads, historyStart, scanHistory } from '../../../server/sources/discovery.ts';
import { FixtureScenarioError, parseFixtureScenario } from '../../../server/sources/fixture/scenario.ts';
import { createWhitelist, createWindowGuard, guardPortsForRun, SourceGuardError, type WindowGuardInput } from '../../../server/sources/guards.ts';
import { SlackSourceError, type SlackMessage } from '../../../server/sources/ports.ts';
import { CH, DAY, HOUR, LOGIN, ROOT, SOURCES, START, U, iso, permalink, ref, sha, syntheticScenario, ts, withManyRoots } from './synthetic.ts';
import { makeTestbed } from './testbed.ts';

const ALL = { oldest: ts(-60 * DAY), latest: ts(0) };

describe('1. thread reads by any ts in the thread; a not-yet-visible root is no deletion', () => {
  it('a reply ts returns the whole thread', async () => {
    const { slack } = makeTestbed();
    const page = await slack.readThread(CH.alpha, ts(ROOT.recent + 30), null);
    expect(page.messages.map((m) => m.ts)).toEqual([ts(ROOT.recent), ts(ROOT.recent + 30), ts(ROOT.recent + 60)]);
  });

  it('a root timed after the clock is not reported as deleted', async () => {
    const { slack, control } = makeTestbed();
    control.timeline.postMessage({ channelId: CH.alpha, id: ref(HOUR), user: U.one, text: 'Later.', threadRoot: null });
    const error = await slack.readThread(CH.alpha, ts(HOUR), null).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(SlackSourceError);
    expect((error as SlackSourceError).kind).not.toBe('deleted');
  });
});

describe('2. a thread_ts followed by punctuation', () => {
  it('still resolves to the thread', () => {
    const link = permalink(CH.alpha, ts(ROOT.recent + 30), ts(ROOT.recent));
    const bare = `https://test-ws.slack.com/archives/${CH.beta}/p${ts(ROOT.beta + 5).replace('.', '')}?thread_ts=${ts(ROOT.beta)}`;
    expect(extractReferencedThreads([`See ${link}.`, `(${link}), and ${bare}.`], 'test-ws.slack.com')).toEqual([
      { channelId: CH.alpha, rootTs: ts(ROOT.recent) },
      { channelId: CH.beta, rootTs: ts(ROOT.beta) },
    ]);
  });
});

describe('3. history bounds are inclusive on both ends (what Slack can provide)', () => {
  it('a message exactly at oldest or at latest is returned', async () => {
    const { slack } = makeTestbed();
    const page = await slack.readHistory(CH.alpha, { oldest: ts(ROOT.recent), latest: ts(ROOT.lone) }, null);
    expect(page.messages.map((m) => m.ts)).toEqual([ts(ROOT.lone), ts(ROOT.recent)]);
  });

  it('adjacent slices sharing a boundary message still read it exactly once', async () => {
    const { slack } = makeTestbed();
    const scan = await scanHistory(
      slack,
      CH.alpha,
      [
        { oldest: ts(-3 * DAY), latest: ts(ROOT.recent) },
        { oldest: ts(ROOT.recent), latest: ts(0) },
      ],
      createPageBudget(10),
    );
    expect(scan.messages.filter((m) => m.ts === ts(ROOT.recent))).toHaveLength(1);
  });
});

describe('4. PRs updated after the clock or the run bound', () => {
  it('a PR whose update lies after the clock is not listed', async () => {
    const scenario = syntheticScenario();
    const later = { ...scenario.github.prs[0]!, number: 21, key: 'Y', headSha: sha('e'), createdOffsetMinutes: -60, updatedOffsetMinutes: 60 };
    const { github } = makeTestbed({
      scenario: { ...scenario, github: { ...scenario.github, prs: [...scenario.github.prs, later], prFiles: { ...scenario.github.prFiles, 21: scenario.github.prFiles[10]! } } },
    });
    expect((await github.listPullsUpdatedSince(iso(-1))).map((p) => p.number)).not.toContain(21);
  });

  it('the run admits only PRs updated at or before its upper bound', async () => {
    const bed = makeTestbed();
    const whitelist = createWhitelist(SOURCES);
    // Bound two days ago: PR 10 (updated a day ago) is after it.
    const guard = createWindowGuard({ window: { since: iso(-14 * DAY), upperBound: iso(-2 * DAY) }, lookbackDays: 30, whitelist, knownThreads: [], trackedPrs: [] });
    const ports = guardPortsForRun({ slack: bed.slack, github: bed.github }, guard, whitelist);
    const listed = await ports.github.listPullsUpdatedSince(iso(-14 * DAY));
    expect(listed.map((p) => p.number)).toEqual([11, 12]);
    expect(guard.allowsPull(10)).toBe(false);
  });
});

describe('5. cursors survive mutations between pages', () => {
  const collect = async (bed: ReturnType<typeof makeTestbed>, mutate: () => void) => {
    const first = await bed.slack.readHistory(CH.alpha, ALL, null);
    mutate();
    const seen: SlackMessage[] = [...first.messages];
    let cursor = first.nextCursor;
    while (cursor !== null) {
      const page = await bed.slack.readHistory(CH.alpha, ALL, cursor);
      seen.push(...page.messages);
      cursor = page.nextCursor;
    }
    return seen.map((m) => m.ts);
  };

  it('a new newer root between pages neither duplicates nor skips', async () => {
    const bed = makeTestbed({ scenario: withManyRoots(syntheticScenario(), 4), historyPageSize: 2 });
    const before = await collect(makeTestbed({ scenario: withManyRoots(syntheticScenario(), 4), historyPageSize: 2 }), () => undefined);
    const seen = await collect(bed, () => bed.control.timeline.postMessage({ channelId: CH.alpha, id: ref(-30), user: U.one, text: 'New.', threadRoot: null }));
    expect(new Set(seen).size).toBe(seen.length);
    expect(seen).toEqual(before);
  });

  it('a deletion on an earlier page skips nothing', async () => {
    const bed = makeTestbed({ scenario: withManyRoots(syntheticScenario(), 4), historyPageSize: 2 });
    const reference = await collect(makeTestbed({ scenario: withManyRoots(syntheticScenario(), 4), historyPageSize: 2 }), () => undefined);
    const firstTwo = reference.slice(0, 2);
    const seen = await collect(bed, () => bed.control.timeline.deleteMessage({ channelId: CH.alpha, id: ref(-10 * HOUR, 7) }));
    expect(seen).toEqual(reference);
    expect(firstTwo).toContain(ts(-10 * HOUR, 7));
  });
});

describe('6. a negative lookback is clamped to zero', () => {
  it('historyStart and the window guard never extend past since', () => {
    expect(historyStart(iso(-14 * DAY), -5)).toBe(iso(-14 * DAY));
    const guard = createWindowGuard({ window: { since: iso(-14 * DAY), upperBound: START }, lookbackDays: -5, whitelist: createWhitelist(SOURCES), knownThreads: [], trackedPrs: [] });
    expect(guard.allowsHistory(CH.alpha, { oldest: ts(-14 * DAY), latest: ts(0) })).toBe(true);
    expect(guard.allowsHistory(CH.alpha, { oldest: ts(-15 * DAY), latest: ts(0) })).toBe(false);
  });
});

describe('7. PR file contents with no PR fixture', () => {
  it('are reported', () => {
    const scenario = syntheticScenario();
    const bad = { ...scenario, github: { ...scenario.github, prFiles: { ...scenario.github.prFiles, 77: { 'x.ts': 'x\n' } } } };
    expect(() => parseFixtureScenario(bad)).toThrow(FixtureScenarioError);
    expect(() => parseFixtureScenario(bad)).toThrow(/pr-77/);
  });
});

describe('8. line-range digests', () => {
  it('an empty file has no lines', () => {
    expect(lineRangeDigest('', 1, 1)).toBeNull();
  });

  it('CRLF and LF give the same digest', () => {
    expect(lineRangeDigest('a\r\nb\r\nc\r\n', 2, 3)).toBe(lineRangeDigest('a\nb\nc\n', 2, 3));
  });
});

describe('9. file, tree and issue reads are bounded per run', () => {
  function run(extra: Partial<WindowGuardInput> = {}) {
    const bed = makeTestbed();
    const whitelist = createWhitelist(SOURCES);
    const guard = createWindowGuard({ window: { since: iso(-14 * DAY), upperBound: START }, lookbackDays: 30, whitelist, knownThreads: [], trackedPrs: [], ...extra });
    return { bed, ports: guardPortsForRun({ slack: bed.slack, github: bed.github }, guard, whitelist) };
  }
  const refused = async (p: Promise<unknown>) => expect(await p.then(() => null, (e: unknown) => e)).toBeInstanceOf(SourceGuardError);

  it('files and trees only at the default branch, its head, candidate or tracked PR heads and pinned commits', async () => {
    const { bed, ports } = run({ trackedPrs: [13], pinnedRefs: [sha('c')] });
    await expect(ports.github.getFileAtRef('web/widget.ts', 'main')).resolves.toBeTruthy();
    const head = await ports.github.getDefaultBranchHead();
    await expect(ports.github.getTree(head.sha)).resolves.toBeTruthy();
    await refused(ports.github.getFileAtRef('web/widget.ts', sha('a')));
    await ports.github.listPullsUpdatedSince(iso(-14 * DAY));
    await ports.github.getPull(10);
    await expect(ports.github.getFileAtRef('web/widget.ts', sha('a'))).resolves.toBeTruthy();
    await ports.github.getPull(13);
    await expect(ports.github.getTree(sha('d'))).resolves.toBeTruthy();
    await expect(ports.github.getFileAtRef('web/added.ts', sha('c'))).resolves.toBeTruthy();
    const calls = bed.control.counters.count('github');
    await refused(ports.github.getTree(sha('9')));
    expect(bed.control.counters.count('github')).toBe(calls);
  });

  it('issues only for the persona’s logins and tasks', async () => {
    const { ports } = run({ assigneeLogins: [LOGIN.one], taskIds: [3] });
    await expect(ports.github.listIssuesAssignedTo(LOGIN.one)).resolves.toHaveLength(2);
    await refused(ports.github.listIssuesAssignedTo(LOGIN.two));
    await expect(ports.github.getIssue(1)).resolves.toBeTruthy();
    await expect(ports.github.getIssue(3)).resolves.toBeTruthy();
    const { ports: other } = run();
    await refused(other.github.getIssue(1));
  });
});
