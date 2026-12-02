// The fixture Slack adapter (plan §8 step 2) and the fixture-control interface it implements: timeline,
// faults, barriers, counters, latency. Deletion shapes follow E-1.
import { describe, expect, it } from 'vitest';
import { SlackSourceError, type SlackMessage } from '../../../server/sources/ports.ts';
import { CH, DAY, HOUR, ROOT, START, U, ref, ts } from './synthetic.ts';
import { makeTestbed } from './testbed.ts';

const ALL = { oldest: ts(-60 * DAY), latest: ts(0) };
const texts = (messages: readonly SlackMessage[]) => messages.map((m) => m.text);
const tsList = (messages: readonly SlackMessage[]) => messages.map((m) => m.ts);

async function rejection(promise: Promise<unknown>): Promise<SlackSourceError> {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(SlackSourceError);
  return error as SlackSourceError;
}

describe('history', () => {
  it('returns only thread roots, newest first, with oldest ≤ ts ≤ latest', async () => {
    const { slack } = makeTestbed();
    const page = await slack.readHistory(CH.alpha, ALL, null);
    expect(tsList(page.messages)).toEqual([ts(ROOT.lone), ts(ROOT.recent), ts(ROOT.edited), ts(ROOT.oldReply), ts(ROOT.oldQuiet), ts(ROOT.ancient)]);
    expect(page.nextCursor).toBeNull();
    // No reply ever appears in history.
    expect(page.messages.every((m) => m.threadTs === null || m.threadTs === m.ts)).toBe(true);

    const bounded = await slack.readHistory(CH.alpha, { oldest: ts(ROOT.recent), latest: ts(ROOT.lone) }, null);
    expect(tsList(bounded.messages)).toEqual([ts(ROOT.lone), ts(ROOT.recent)]);
  });

  it('pages with an opaque cursor and the configured page size, with no duplicates', async () => {
    const { slack } = makeTestbed({ historyPageSize: 2 });
    const seen: string[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const page = await slack.readHistory(CH.alpha, ALL, cursor);
      expect(page.messages.length).toBeLessThanOrEqual(2);
      seen.push(...tsList(page.messages));
      cursor = page.nextCursor;
      pages += 1;
    } while (cursor !== null);
    expect(pages).toBe(3);
    expect(seen).toEqual([ts(ROOT.lone), ts(ROOT.recent), ts(ROOT.edited), ts(ROOT.oldReply), ts(ROOT.oldQuiet), ts(ROOT.ancient)]);
  });

  it('marks a root with replies (thread_ts, reply count, latest reply) and a lone root', async () => {
    const { slack } = makeTestbed();
    const page = await slack.readHistory(CH.alpha, ALL, null);
    const recent = page.messages.find((m) => m.ts === ts(ROOT.recent));
    expect(recent).toMatchObject({ threadTs: ts(ROOT.recent), replyCount: 2, latestReply: ts(ROOT.recent + 60), user: U.one, subtype: null });
    expect(recent?.reactions).toEqual([{ name: 'white_check_mark', users: [U.two] }]);
    const lone = page.messages.find((m) => m.ts === ts(ROOT.lone));
    expect(lone).toMatchObject({ threadTs: null, replyCount: 0, latestReply: null });
  });

  it('a whitelisted channel that no longer exists is a channel-level error, never a deletion', async () => {
    const { slack } = makeTestbed();
    for (const call of [slack.readHistory(CH.missing, ALL, null), slack.readThread(CH.missing, ts(ROOT.recent), null), slack.getChannel(CH.missing)]) {
      const error = await rejection(call);
      expect(error.kind).toBe('channel_or_access');
      expect(error.code).toBe('channel_not_found');
    }
  });

  it('getChannel returns the channel', async () => {
    const { slack } = makeTestbed();
    await expect(slack.getChannel(CH.alpha)).resolves.toEqual({ id: CH.alpha, name: 'alpha' });
  });
});

describe('threads', () => {
  it('returns the root, then every reply oldest first, with user IDs and reactions', async () => {
    const { slack } = makeTestbed();
    const page = await slack.readThread(CH.alpha, ts(ROOT.recent), null);
    expect(tsList(page.messages)).toEqual([ts(ROOT.recent), ts(ROOT.recent + 30), ts(ROOT.recent + 60)]);
    expect(page.messages.map((m) => m.user)).toEqual([U.one, U.two, U.three]);
    expect(page.messages.slice(1).every((m) => m.threadTs === ts(ROOT.recent) && m.replyCount === 0)).toBe(true);
    expect(page.messages[0]?.reactions).toEqual([{ name: 'white_check_mark', users: [U.two] }]);
    expect(page.nextCursor).toBeNull();
  });

  it('a lone root reads as a one-message thread', async () => {
    const { slack } = makeTestbed();
    const page = await slack.readThread(CH.alpha, ts(ROOT.lone), null);
    expect(texts(page.messages)).toEqual(['A new proposal with no replies yet.']);
  });

  it('pages replies', async () => {
    const { slack } = makeTestbed({ threadPageSize: 2 });
    const first = await slack.readThread(CH.alpha, ts(ROOT.recent), null);
    expect(first.messages).toHaveLength(2);
    expect(first.nextCursor).not.toBeNull();
    const second = await slack.readThread(CH.alpha, ts(ROOT.recent), first.nextCursor);
    expect(tsList(second.messages)).toEqual([ts(ROOT.recent + 60)]);
    expect(second.nextCursor).toBeNull();
  });

  it('a message edited before reset carries its edited ts', async () => {
    const { slack } = makeTestbed();
    const page = await slack.readThread(CH.alpha, ts(ROOT.edited), null);
    expect(page.messages[0]?.editedTs).toBe(ts(ROOT.edited + 10));
  });

  it('an unknown ts in a known channel is thread_not_found', async () => {
    const { slack } = makeTestbed();
    const error = await rejection(slack.readThread(CH.alpha, ts(-7 * DAY), null));
    expect(error.code).toBe('thread_not_found');
    expect(error.kind).toBe('deleted');
  });
});

describe('timeline mutations', () => {
  it('an edit keeps the ts and sets the edited ts (E-1 step 2)', async () => {
    const { slack, control } = makeTestbed();
    control.clock.advance(5 * 60_000);
    control.timeline.editMessage({ channelId: CH.alpha, id: ref(ROOT.recent + 30), text: 'Agreed, with one change.' });
    const page = await slack.readThread(CH.alpha, ts(ROOT.recent), null);
    expect(page.messages[1]).toMatchObject({ ts: ts(ROOT.recent + 30), text: 'Agreed, with one change.', editedTs: ts(5) });
  });

  it('reactions are added and removed; removing the last user removes the reaction', async () => {
    const { slack, control } = makeTestbed();
    control.timeline.addReaction({ channelId: CH.alpha, id: ref(ROOT.recent), name: 'eyes', user: U.three });
    control.timeline.addReaction({ channelId: CH.alpha, id: ref(ROOT.recent), name: 'white_check_mark', user: U.three });
    let root = (await slack.readThread(CH.alpha, ts(ROOT.recent), null)).messages[0];
    expect(root?.reactions).toEqual([
      { name: 'white_check_mark', users: [U.two, U.three] },
      { name: 'eyes', users: [U.three] },
    ]);
    control.timeline.removeReaction({ channelId: CH.alpha, id: ref(ROOT.recent), name: 'eyes', user: U.three });
    root = (await slack.readThread(CH.alpha, ts(ROOT.recent), null)).messages[0];
    expect(root?.reactions).toEqual([{ name: 'white_check_mark', users: [U.two, U.three] }]);
  });

  it('posting a root and a reply updates history and the thread', async () => {
    const { slack, control } = makeTestbed();
    control.timeline.postMessage({ channelId: CH.alpha, id: ref(-30), user: U.two, text: 'A fresh root.', threadRoot: null });
    control.timeline.postMessage({ channelId: CH.alpha, id: ref(-10), user: U.three, text: 'First reply.', threadRoot: ref(ROOT.lone) });
    const history = await slack.readHistory(CH.alpha, ALL, null);
    expect(history.messages[0]?.ts).toBe(ts(-30));
    const lone = history.messages.find((m) => m.ts === ts(ROOT.lone));
    expect(lone).toMatchObject({ threadTs: ts(ROOT.lone), replyCount: 1, latestReply: ts(-10) });
    expect(texts((await slack.readThread(CH.alpha, ts(ROOT.lone), null)).messages)).toEqual(['A new proposal with no replies yet.', 'First reply.']);
  });

  it('a message timed after the clock is invisible until the clock reaches it', async () => {
    const { slack, control } = makeTestbed();
    control.timeline.postMessage({ channelId: CH.alpha, id: ref(HOUR), user: U.two, text: 'Later.', threadRoot: null });
    const latest = { oldest: ALL.oldest, latest: ts(2 * HOUR) };
    expect(tsList((await slack.readHistory(CH.alpha, latest, null)).messages)).not.toContain(ts(HOUR));
    control.clock.advance(HOUR * 60_000);
    expect(tsList((await slack.readHistory(CH.alpha, latest, null)).messages)).toContain(ts(HOUR));
  });

  it('refuses a colliding ts, a reply to a reply and an unknown channel', () => {
    const { control } = makeTestbed();
    expect(() => control.timeline.postMessage({ channelId: CH.alpha, id: ref(ROOT.lone), user: U.one, text: 'x', threadRoot: null })).toThrow();
    expect(() =>
      control.timeline.postMessage({ channelId: CH.alpha, id: ref(-5), user: U.one, text: 'x', threadRoot: ref(ROOT.recent + 30) }),
    ).toThrow();
    expect(() => control.timeline.postMessage({ channelId: CH.missing, id: ref(-5), user: U.one, text: 'x', threadRoot: null })).toThrow();
  });

  describe('deletions observed in E-1', () => {
    it('a deleted reply is missing from a readable thread', async () => {
      const { slack, control } = makeTestbed();
      control.timeline.deleteMessage({ channelId: CH.alpha, id: ref(ROOT.recent + 60) });
      const page = await slack.readThread(CH.alpha, ts(ROOT.recent), null);
      expect(tsList(page.messages)).toEqual([ts(ROOT.recent), ts(ROOT.recent + 30)]);
      expect(page.messages[0]).toMatchObject({ replyCount: 1, latestReply: ts(ROOT.recent + 30) });
    });

    it('a deleted lone root is thread_not_found and leaves history', async () => {
      const { slack, control } = makeTestbed();
      control.timeline.deleteMessage({ channelId: CH.alpha, id: ref(ROOT.lone) });
      const error = await rejection(slack.readThread(CH.alpha, ts(ROOT.lone), null));
      expect(error).toMatchObject({ kind: 'deleted', code: 'thread_not_found' });
      expect(tsList((await slack.readHistory(CH.alpha, ALL, null)).messages)).not.toContain(ts(ROOT.lone));
    });

    it('a deleted root with replies becomes a placeholder; the replies stay readable', async () => {
      const { slack, control } = makeTestbed();
      control.timeline.deleteMessage({ channelId: CH.alpha, id: ref(ROOT.recent) });
      const page = await slack.readThread(CH.alpha, ts(ROOT.recent), null);
      expect(page.messages[0]).toMatchObject({ ts: ts(ROOT.recent), subtype: 'tombstone', reactions: [], replyCount: 2 });
      expect(page.messages[0]?.text).not.toContain('Proposal');
      expect(texts(page.messages.slice(1))).toEqual(['Agreed.', 'Noted, thanks.']);
      const inHistory = (await slack.readHistory(CH.alpha, ALL, null)).messages.find((m) => m.ts === ts(ROOT.recent));
      expect(inHistory?.subtype).toBe('tombstone');
    });

    it('once a placeholder root loses its last reply, the thread is gone', async () => {
      const { slack, control } = makeTestbed();
      control.timeline.deleteMessage({ channelId: CH.alpha, id: ref(ROOT.recent) });
      control.timeline.deleteMessage({ channelId: CH.alpha, id: ref(ROOT.recent + 30) });
      control.timeline.deleteMessage({ channelId: CH.alpha, id: ref(ROOT.recent + 60) });
      expect((await rejection(slack.readThread(CH.alpha, ts(ROOT.recent), null))).code).toBe('thread_not_found');
    });
  });
});

describe('fixture control: faults, barriers, counters, latency', () => {
  it('a fault fails matching calls only, the given number of times', async () => {
    const { slack, control } = makeTestbed();
    control.faults.inject(
      { port: 'slack', method: 'readThread', channelId: CH.alpha, rootTs: ts(ROOT.recent) },
      { port: 'slack', kind: 'channel_or_access', code: 'not_in_channel' },
      1,
    );
    expect(await rejection(slack.readThread(CH.alpha, ts(ROOT.recent), null))).toMatchObject({ kind: 'channel_or_access', code: 'not_in_channel' });
    await expect(slack.readThread(CH.alpha, ts(ROOT.lone), null)).resolves.toBeTruthy();
    await expect(slack.readThread(CH.alpha, ts(ROOT.recent), null)).resolves.toBeTruthy();
  });

  it('a fault with no count lasts until cleared', async () => {
    const { slack, control } = makeTestbed();
    const fault = control.faults.inject({ port: 'slack', channelId: CH.beta }, { port: 'slack', kind: 'transient', code: 'ratelimited' }, null);
    for (let i = 0; i < 3; i += 1) expect((await rejection(slack.readHistory(CH.beta, ALL, null))).code).toBe('ratelimited');
    fault.clear();
    await expect(slack.readHistory(CH.beta, ALL, null)).resolves.toBeTruthy();
    control.faults.inject({ port: 'slack' }, { port: 'slack', kind: 'transient', code: 'internal_error' }, null);
    control.faults.clearAll();
    await expect(slack.getChannel(CH.beta)).resolves.toBeTruthy();
  });

  it('refuses a fault whose error is for another port', () => {
    const { control } = makeTestbed();
    expect(() => control.faults.inject({ port: 'slack' }, { port: 'github', kind: 'transient', code: '502' }, 1)).toThrow();
  });

  it('counts every call per port and method, faulted ones included', async () => {
    const { slack, github, control } = makeTestbed();
    control.faults.inject({ port: 'slack', method: 'getChannel' }, { port: 'slack', kind: 'transient', code: 'internal_error' }, 1);
    await slack.readHistory(CH.alpha, ALL, null);
    await slack.readThread(CH.alpha, ts(ROOT.recent), null);
    await slack.getChannel(CH.alpha).catch(() => undefined);
    await github.getDefaultBranchHead();
    expect(control.counters.count('slack')).toBe(3);
    expect(control.counters.count('slack', 'readThread')).toBe(1);
    expect(control.counters.count('slack', 'getChannel')).toBe(1);
    expect(control.counters.count('github')).toBe(1);
    expect(control.counters.count('llm')).toBe(0);
    control.counters.reset();
    expect(control.counters.count('slack')).toBe(0);
  });

  it('a barrier holds a fetch that already read its state until released (a delayed fetch, INV-27)', async () => {
    const { slack, control } = makeTestbed();
    const barrier = control.barriers.pause({ port: 'slack', method: 'readThread', rootTs: ts(ROOT.recent) });
    let settled = false;
    const delayed = slack.readThread(CH.alpha, ts(ROOT.recent), null).then((page) => {
      settled = true;
      return page;
    });
    await barrier.reached;
    control.timeline.editMessage({ channelId: CH.alpha, id: ref(ROOT.recent), text: 'Proposal, edited while the fetch waited.' });
    await Promise.resolve();
    expect(settled).toBe(false);
    // Other calls pass the barrier.
    await expect(slack.readThread(CH.alpha, ts(ROOT.lone), null)).resolves.toBeTruthy();
    barrier.release();
    expect((await delayed).messages[0]?.text).toBe('Proposal: rename the field.');
    // After release, later matching calls pass and see the edit.
    expect((await slack.readThread(CH.alpha, ts(ROOT.recent), null)).messages[0]?.text).toBe('Proposal, edited while the fetch waited.');
  });

  it('applies the configured fixture latency (A-6)', async () => {
    const { slack } = makeTestbed({ latencyMs: { slack: 40, github: 0, llm: 0 } });
    const started = performance.now();
    await slack.getChannel(CH.alpha);
    expect(performance.now() - started).toBeGreaterThanOrEqual(35);
  });

  it('exposes the fake clock the world uses', () => {
    const { control } = makeTestbed();
    expect(control.clock.now()).toBe(START);
  });
});
