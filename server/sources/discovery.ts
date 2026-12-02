// Discovery primitives (plan §8 step 4; design §5 stage 2; R2-6, C3, V9, OV4-2, OV4-3, OV5-11, X1, X-5).
// The continuation registry and the Partial/coverage decisions are the pipeline's (WP5); these
// functions read, filter and order.
//
// - History: `history(oldest = since − lookback)`; a root counts when it was created at or after `since`
//   (even with no replies) or its `latest_reply` is at or after `since`.
// - Slices: the history range is split into fixed slices aligned to its start, read oldest slice first
//   within a per-run page budget. Slack returns a slice newest first, so the position inside a partly
//   read slice is the oldest ts read so far; resuming reads [slice.oldest, position).
// - Known threads: least recently attempted first (the later of last_checked_at and last_failed_at),
//   within the budget, so a thread that always fails doesn't starve the others (OV5-11).
// - Referenced threads: Slack permalinks in a PR's title and body, allowlisted or not (X-5).
import { classifySourceError, PAGE_CAP_CODE, slackError, type SourceFailure } from './errors.ts';
import type { SlackMessage, SlackPort, SlackReplyWindow } from './ports.ts';
import { addDays, compareSlackTs, isoToSlackTs, previousSlackTs } from './slackTime.ts';

/** UD-17: thread starts at most 30 days before the window. A larger configured lookback is capped. */
export const MAX_LOOKBACK_DAYS = 30;

/** The lookback in days, between 0 and MAX_LOOKBACK_DAYS (UD-17). */
export function clampLookback(lookbackDays: number): number {
  return Math.max(0, Math.min(lookbackDays, MAX_LOOKBACK_DAYS));
}

/** A history slice [oldest, latest), as Slack ts. The port's bounds are inclusive, so a read asks for [oldest, latest − 1 µs]. */
export interface HistorySlice {
  readonly oldest: string;
  readonly latest: string;
}

/** The start of the history range: `since` minus the lookback (capped at 30 days, UD-17). ISO. */
export function historyStart(sinceIso: string, lookbackDays: number): string {
  return addDays(sinceIso, -clampLookback(lookbackDays));
}

/** Fixed slices of `sliceHours` aligned to `startIso`; the last one ends at `endIso`. */
export function historySlices(startIso: string, endIso: string, sliceHours: number): HistorySlice[] {
  if (!(sliceHours > 0)) throw new RangeError(`slice width must be positive, got ${sliceHours} h`);
  const start = Date.parse(startIso);
  const end = Date.parse(endIso);
  if (Number.isNaN(start) || Number.isNaN(end)) throw new TypeError(`not an ISO range: ${startIso} … ${endIso}`);
  const width = sliceHours * 3600 * 1000;
  const slices: HistorySlice[] = [];
  for (let t = start; t < end; t += width) {
    slices.push({ oldest: isoToSlackTs(new Date(t).toISOString()), latest: isoToSlackTs(new Date(Math.min(t + width, end)).toISOString()) });
  }
  return slices;
}

export interface PageBudget {
  readonly limit: number;
  readonly used: number;
  readonly exhausted: boolean;
  /** Takes one page; false (and nothing taken) once the limit is reached. */
  tryTake(): boolean;
}

/** One run's history page budget (limits.slack.pageCapPerRun), shared by every channel it reads. */
export function createPageBudget(limit: number): PageBudget {
  let used = 0;
  return {
    limit,
    get used() {
      return used;
    },
    get exhausted() {
      return used >= limit;
    },
    tryTake() {
      if (used >= limit) return false;
      used += 1;
      return true;
    },
  };
}

/** A slice to read; `before` resumes a partly read slice (read only messages older than it). */
export interface SliceRequest extends HistorySlice {
  readonly before?: string | null;
}

export type SliceOutcome =
  | { readonly slice: SliceRequest; readonly status: 'covered' }
  /** `position`: the oldest ts read; resume with `before = position`. */
  | { readonly slice: SliceRequest; readonly status: 'partial'; readonly position: string }
  | { readonly slice: SliceRequest; readonly status: 'unread' }
  | { readonly slice: SliceRequest; readonly status: 'failed'; readonly failure: SourceFailure };

export interface HistoryScan {
  /** Every message the pages returned, newest first within each slice. */
  readonly messages: readonly SlackMessage[];
  readonly slices: readonly SliceOutcome[];
  readonly pagesRead: number;
  /** The budget ran out before every slice was covered (Partial upstream, R2-6). */
  readonly pageCapHit: boolean;
  /** The first source failure, which stops this channel's scan; null if none. */
  readonly failure: SourceFailure | null;
}

/** Reads `slices` in order within `budget`; stops at the first failure or when the budget runs out. */
export async function scanHistory(slack: SlackPort, channelId: string, slices: readonly SliceRequest[], budget: PageBudget, check = () => {}): Promise<HistoryScan> {
  const messages: SlackMessage[] = [];
  const outcomes: SliceOutcome[] = [];
  let pagesRead = 0;
  let pageCapHit = false;
  let failure: SourceFailure | null = null;

  for (const slice of slices) {
    if (pageCapHit || failure !== null) {
      outcomes.push({ slice, status: 'unread' });
      continue;
    }
    const range = { oldest: slice.oldest, latest: previousSlackTs(slice.before ?? slice.latest) };
    let cursor: string | null = null;
    let position: string | null = null;
    for (;;) {
      check();
      if (!budget.tryTake()) {
        pageCapHit = true;
        outcomes.push(position === null ? { slice, status: 'unread' } : { slice, status: 'partial', position });
        break;
      }
      let page;
      try {
        page = await slack.readHistory(channelId, range, cursor);
      } catch (error) {
        const classified = classifySourceError(error);
        if (classified === null) throw error;
        failure = classified;
        outcomes.push({ slice, status: 'failed', failure: classified });
        break;
      }
      pagesRead += 1;
      messages.push(...page.messages);
      const oldest = page.messages.at(-1);
      if (oldest) position = oldest.ts;
      if (page.nextCursor === null) {
        outcomes.push({ slice, status: 'covered' });
        break;
      }
      cursor = page.nextCursor;
    }
  }
  return { messages, slices: outcomes, pagesRead, pageCapHit, failure };
}

export interface DiscoveredThread {
  readonly channelId: string;
  readonly rootTs: string;
  /** Created at or after `since` (else found by a reply at or after `since`, C3). */
  readonly createdInWindow: boolean;
  readonly replyCount: number;
  readonly latestReply: string | null;
}

/** Thread roots in the window: created at or after `since`, or with `latest_reply` at or after it (R2-6, C3). */
export function selectWindowThreads(channelId: string, messages: readonly SlackMessage[], sinceIso: string): DiscoveredThread[] {
  const sinceTs = isoToSlackTs(sinceIso);
  const seen = new Set<string>();
  const threads: DiscoveredThread[] = [];
  for (const m of messages) {
    const isRoot = m.threadTs === null || m.threadTs === m.ts;
    if (!isRoot || seen.has(m.ts)) continue;
    const createdInWindow = compareSlackTs(m.ts, sinceTs) >= 0;
    const repliedInWindow = m.latestReply !== null && compareSlackTs(m.latestReply, sinceTs) >= 0;
    if (!createdInWindow && !repliedInWindow) continue;
    seen.add(m.ts);
    threads.push({ channelId, rootTs: m.ts, createdInWindow, replyCount: m.replyCount, latestReply: m.latestReply });
  }
  return threads;
}

export interface KnownThread {
  readonly channelId: string;
  readonly rootTs: string;
  readonly lastCheckedAt: string | null;
  readonly lastFailedAt: string | null;
}

export interface KnownThreadSelection<T extends KnownThread> {
  readonly selected: readonly T[];
  readonly deferred: readonly T[];
  /** M in "known decision threads refreshed: N of M". */
  readonly total: number;
}

function lastAttempt(t: KnownThread): number {
  const times = [t.lastCheckedAt, t.lastFailedAt].filter((x): x is string => x !== null).map((x) => Date.parse(x));
  return times.length === 0 ? Number.NEGATIVE_INFINITY : Math.max(...times);
}

/** The least recently attempted known threads first, at most `budget` of them (V9, OV5-11). */
export function selectKnownThreads<T extends KnownThread>(known: readonly T[], budget: number): KnownThreadSelection<T> {
  const ordered = [...known].sort((a, b) => {
    const byAttempt = lastAttempt(a) - lastAttempt(b);
    if (byAttempt !== 0 && !Number.isNaN(byAttempt)) return byAttempt;
    if (a.channelId !== b.channelId) return a.channelId < b.channelId ? -1 : 1;
    return a.rootTs < b.rootTs ? -1 : a.rootTs > b.rootTs ? 1 : 0;
  });
  const take = Math.max(0, Math.floor(budget));
  return { selected: ordered.slice(0, take), deferred: ordered.slice(take), total: known.length };
}

export interface ReferencedThread {
  readonly channelId: string;
  readonly rootTs: string;
}

const CHANNEL_ID = /^[CGD][A-Z0-9]{2,}$/;

/**
 * Threads referenced by Slack permalinks in the given texts (a PR's title and body) for the configured
 * workspace, allowlisted or not (X-5). A reply's permalink refers to its thread (`thread_ts`).
 * First-appearance order, without duplicates.
 */
export function extractReferencedThreads(texts: readonly string[], workspaceDomain: string): ReferencedThread[] {
  const domain = workspaceDomain.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const permalink = new RegExp(`https?://${domain}/archives/([A-Za-z0-9]+)/p(\\d{10})(\\d{6})(\\?[^\\s<>|()\\[\\]"']*)?`, 'gi');
  const seen = new Set<string>();
  const threads: ReferencedThread[] = [];
  for (const text of texts) {
    for (const match of text.matchAll(permalink)) {
      const [, channelId = '', seconds = '', micros = '', query = ''] = match;
      if (!CHANNEL_ID.test(channelId)) continue;
      const rootTs = /[?&]thread_ts=(\d{10}\.\d{6})(?!\d)/.exec(query)?.[1] ?? `${seconds}.${micros}`;
      const key = `${channelId}:${rootTs}`;
      if (seen.has(key)) continue;
      seen.add(key);
      threads.push({ channelId, rootTs });
    }
  }
  return threads;
}

/** The root and every reply of a thread, page by page; more than `maxPages` pages is a page cap. */
export async function readWholeThread(slack: SlackPort, channelId: string, rootTs: string, maxPages: number, replyWindow?: SlackReplyWindow): Promise<SlackMessage[]> {
  const messages: SlackMessage[] = [];
  let cursor: string | null = null;
  for (let page = 0; ; page += 1) {
    if (page >= maxPages) throw slackError(PAGE_CAP_CODE, `thread ${channelId}:${rootTs} has more than ${maxPages} pages`);
    const result = await slack.readThread(channelId, rootTs, cursor, replyWindow);
    messages.push(...result.messages);
    if (result.nextCursor === null) return messages;
    cursor = result.nextCursor;
  }
}
