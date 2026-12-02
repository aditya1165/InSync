// Discovery primitives (plan §8 step 4): window roots (R2-6, §14.8 unit half / C3), slices with a page
// budget (§14.32 and §14.45 unit halves), known-thread rotation (§14.61 unit half, OV5-11) and
// referenced-thread extraction (X-5).
import { describe, expect, it } from 'vitest';
import {
  createPageBudget,
  extractReferencedThreads,
  historySlices,
  historyStart,
  readWholeThread,
  scanHistory,
  selectKnownThreads,
  selectWindowThreads,
  type KnownThread,
  type SliceRequest,
} from '../../../server/sources/discovery.ts';
import { SlackSourceError } from '../../../server/sources/ports.ts';
import { isoToSlackTs } from '../../../server/sources/slackTime.ts';
import { CH, DAY, DOMAIN, HOUR, ROOT, START, iso, permalink, syntheticScenario, ts, withManyRoots } from './synthetic.ts';
import { makeTestbed } from './testbed.ts';

const since = iso(-14 * DAY);

describe('history range and slices', () => {
  it('starts the history at since − lookback, capped at 30 days (UD-17)', () => {
    expect(historyStart(since, 30)).toBe(iso(-44 * DAY));
    expect(historyStart(since, 7)).toBe(iso(-21 * DAY));
    expect(historyStart(since, 45)).toBe(iso(-44 * DAY));
  });

  it('splits the range into fixed slices aligned to its start, the last ending at the bound', () => {
    const slices = historySlices(iso(-3 * DAY), iso(-12 * HOUR), 24);
    expect(slices).toEqual([
      { oldest: ts(-3 * DAY), latest: ts(-2 * DAY) },
      { oldest: ts(-2 * DAY), latest: ts(-1 * DAY) },
      { oldest: ts(-1 * DAY), latest: ts(-12 * HOUR) },
    ]);
    // A later bound keeps the same full slices (a continuation can match them).
    expect(historySlices(iso(-3 * DAY), iso(0), 24).slice(0, 2)).toEqual(slices.slice(0, 2));
    expect(historySlices(iso(0), iso(0), 24)).toEqual([]);
  });

  it('a page budget hands out pages until its limit', () => {
    const budget = createPageBudget(2);
    expect([budget.tryTake(), budget.tryTake(), budget.tryTake()]).toEqual([true, true, false]);
    expect(budget.used).toBe(2);
    expect(budget.exhausted).toBe(true);
    expect(createPageBudget(1).exhausted).toBe(false);
  });
});

describe('window threads', () => {
  async function discover(scenario = syntheticScenario()) {
    const { slack } = makeTestbed({ scenario });
    const slices = historySlices(historyStart(since, 30), START, 24);
    const scan = await scanHistory(slack, CH.alpha, slices, createPageBudget(1000));
    return { scan, threads: selectWindowThreads(CH.alpha, scan.messages, since) };
  }

  it('finds an unreplied root created in the window (R2-6)', async () => {
    const { threads } = await discover();
    expect(threads.find((t) => t.rootTs === ts(ROOT.lone))).toEqual({
      channelId: CH.alpha,
      rootTs: ts(ROOT.lone),
      createdInWindow: true,
      replyCount: 0,
      latestReply: null,
    });
  });

  it('finds a reply in the window on a root older than the window, within the lookback (C3, §14.8)', async () => {
    const { threads } = await discover();
    expect(threads.find((t) => t.rootTs === ts(ROOT.oldReply))).toMatchObject({ createdInWindow: false, latestReply: ts(-3 * DAY) });
  });

  it('skips an old root with no recent reply, and never reads a root older than the lookback', async () => {
    const { scan, threads } = await discover();
    const roots = threads.map((t) => t.rootTs);
    expect(roots).not.toContain(ts(ROOT.oldQuiet));
    expect(scan.messages.map((m) => m.ts)).not.toContain(ts(ROOT.ancient));
    expect(roots).not.toContain(ts(ROOT.ancient));
    expect(new Set(roots)).toEqual(new Set([ts(ROOT.lone), ts(ROOT.recent), ts(ROOT.edited), ts(ROOT.oldReply)]));
    expect(scan.pageCapHit).toBe(false);
    expect(scan.slices.every((s) => s.status === 'covered')).toBe(true);
  });

  it('ignores replies broadcast to the channel (only roots start threads)', () => {
    const reply = { ts: ts(-1), user: 'U0X', text: '', editedTs: null, threadTs: ts(ROOT.ancient), replyCount: 0, latestReply: null, reactions: [], subtype: 'thread_broadcast' };
    expect(selectWindowThreads(CH.alpha, [reply], since)).toEqual([]);
  });
});

describe('slices within a page budget', () => {
  // 9 filler roots one hour apart, the newest 10 h before reset; page size 2.
  const scenario = withManyRoots(syntheticScenario(), 9);
  const slices = (): SliceRequest[] => historySlices(iso(-2 * DAY), START, 24);

  it('reports covered slices and the position inside a partly read slice', async () => {
    const { slack } = makeTestbed({ scenario, historyPageSize: 2 });
    const scan = await scanHistory(slack, CH.alpha, slices(), createPageBudget(3));
    expect(scan.pagesRead).toBe(3);
    expect(scan.pageCapHit).toBe(true);
    expect(scan.failure).toBeNull();
    // Slice 1 [−2d, −1d) holds RECENT only: one page. Slice 2 [−1d, 0) holds LONE and 9 fillers: 2 of 5 pages.
    expect(scan.slices[0]).toEqual({ slice: slices()[0], status: 'covered' });
    expect(scan.slices[1]).toMatchObject({ status: 'partial' });
    const partial = scan.slices[1];
    if (partial?.status !== 'partial') throw new Error('expected a partial slice');
    expect(partial.position).toBe(scan.messages.at(-1)?.ts);
  });

  it('resumes inside the slice from its position and covers everything exactly once', async () => {
    const { slack } = makeTestbed({ scenario, historyPageSize: 2 });
    const first = await scanHistory(slack, CH.alpha, slices(), createPageBudget(3));
    const partial = first.slices[1];
    if (partial?.status !== 'partial') throw new Error('expected a partial slice');
    const second = await scanHistory(slack, CH.alpha, [{ ...partial.slice, before: partial.position }], createPageBudget(10));
    expect(second.slices.map((s) => s.status)).toEqual(['covered']);
    const all = [...first.messages, ...second.messages].map((m) => m.ts);
    expect(new Set(all).size).toBe(all.length);
    const full = await scanHistory(slack, CH.alpha, slices(), createPageBudget(100));
    expect(new Set(all)).toEqual(new Set(full.messages.map((m) => m.ts)));
    expect(all).toHaveLength(11);
  });

  it('leaves later slices unread once the budget is gone', async () => {
    const { slack } = makeTestbed({ scenario, historyPageSize: 2 });
    const scan = await scanHistory(slack, CH.alpha, slices(), createPageBudget(1));
    expect(scan.slices.map((s) => s.status)).toEqual(['covered', 'unread']);
    expect(scan.pageCapHit).toBe(true);
  });

  it('a budget shared by two channels stops the second one', async () => {
    const { slack } = makeTestbed({ scenario, historyPageSize: 2 });
    const budget = createPageBudget(6);
    const alpha = await scanHistory(slack, CH.alpha, slices(), budget);
    const beta = await scanHistory(slack, CH.beta, historySlices(iso(-4 * DAY), START, 24), budget);
    expect(alpha.pagesRead).toBe(6);
    expect(beta.pagesRead).toBe(0);
    expect(beta.pageCapHit).toBe(true);
    expect(beta.slices.every((s) => s.status === 'unread')).toBe(true);
  });

  it('stops at a source failure and reports it; later slices stay unread', async () => {
    const { slack, control } = makeTestbed({ scenario, historyPageSize: 2 });
    control.faults.inject({ port: 'slack', method: 'readHistory' }, { port: 'slack', kind: 'transient', code: 'ratelimited' }, 1);
    const scan = await scanHistory(slack, CH.alpha, slices(), createPageBudget(10));
    expect(scan.failure).toEqual({ outcome: 'failed', port: 'slack', kind: 'transient', code: 'ratelimited' });
    expect(scan.slices.map((s) => s.status)).toEqual(['failed', 'unread']);
    expect(scan.pageCapHit).toBe(false);
  });
});

describe('known-thread rotation', () => {
  const at = (minutes: number) => iso(minutes);
  const known = (key: string, lastCheckedAt: string | null, lastFailedAt: string | null): KnownThread & { key: string } => ({
    key,
    channelId: CH.alpha,
    rootTs: isoToSlackTs(new Date(Date.parse(START) - key.charCodeAt(0) * 60_000).toISOString()),
    lastCheckedAt,
    lastFailedAt,
  });

  it('orders by the later of last checked and last failed, never-attempted first, within the budget', () => {
    const threads = [known('A', at(-10), null), known('B', null, null), known('C', at(-50), at(-5)), known('D', at(-30), null)];
    const selection = selectKnownThreads(threads, 3);
    expect(selection.selected.map((t) => t.key)).toEqual(['B', 'D', 'A']);
    expect(selection.deferred.map((t) => t.key)).toEqual(['C']);
    expect(selection.total).toBe(4);
  });

  it('a thread that always fails doesn’t starve the others (budget 1, OV5-11)', () => {
    let threads = [known('A', null, null), known('B', at(-100), null), known('C', at(-90), null)];
    const order: string[] = [];
    for (let run = 1; run <= 6; run += 1) {
      const [pick] = selectKnownThreads(threads, 1).selected;
      if (!pick) throw new Error('nothing selected');
      order.push(pick.key);
      const now = at(run);
      threads = threads.map((t) => (t.key !== pick.key ? t : t.key === 'A' ? { ...t, lastFailedAt: now } : { ...t, lastCheckedAt: now }));
    }
    expect(order).toEqual(['A', 'B', 'C', 'A', 'B', 'C']);
  });

  it('breaks ties deterministically', () => {
    const a = { channelId: CH.beta, rootTs: ts(-5), lastCheckedAt: null, lastFailedAt: null };
    const b = { channelId: CH.alpha, rootTs: ts(-5), lastCheckedAt: null, lastFailedAt: null };
    expect(selectKnownThreads([a, b], 2).selected).toEqual([b, a]);
  });
});

describe('referenced threads (X-5)', () => {
  it('extracts root and reply permalinks from a title and a body, allowlisted or not', () => {
    const title = `Fix per ${permalink(CH.alpha, ts(ROOT.recent))}`;
    const body = [
      `Discussed in <${permalink(CH.closed, ts(ROOT.hidden + 1), ts(ROOT.hidden))}|this reply>.`,
      `Again: [link](${permalink(CH.alpha, ts(ROOT.recent))})`,
      `Elsewhere: ${permalink(CH.beta, ts(ROOT.beta), undefined, 'another-ws.slack.com')}`,
      `Lookalike: https://${DOMAIN}.evil.example/archives/${CH.beta}/p${ts(ROOT.beta).replace('.', '')}`,
    ].join('\n');
    expect(extractReferencedThreads([title, body], DOMAIN)).toEqual([
      { channelId: CH.alpha, rootTs: ts(ROOT.recent) },
      { channelId: CH.closed, rootTs: ts(ROOT.hidden) },
    ]);
  });

  it('finds nothing in text without permalinks', () => {
    expect(extractReferencedThreads(['DEC-3 and #12', ''], DOMAIN)).toEqual([]);
  });
});

describe('whole threads', () => {
  it('reads every page of a thread', async () => {
    const { slack } = makeTestbed({ threadPageSize: 2 });
    const messages = await readWholeThread(slack, CH.alpha, ts(ROOT.recent), 5);
    expect(messages.map((m) => m.ts)).toEqual([ts(ROOT.recent), ts(ROOT.recent + 30), ts(ROOT.recent + 60)]);
  });

  it('more pages than allowed is a page cap', async () => {
    const { slack } = makeTestbed({ threadPageSize: 2 });
    const error = await readWholeThread(slack, CH.alpha, ts(ROOT.recent), 1).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(SlackSourceError);
    expect(error).toMatchObject({ kind: 'page_cap', code: 'page_cap' });
  });
});
