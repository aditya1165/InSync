import { canonicalJson } from '#shared/canonical.ts';
import { threadKey } from '../sources/cache.ts';
import {
  clampLookback, createPageBudget, historySlices, historyStart, scanHistory, selectWindowThreads,
  type DiscoveredThread, type SliceRequest,
} from '../sources/discovery.ts';
import { addDays, isoToSlackTs, slackTsToIso } from '../sources/slackTime.ts';
import { settleAll, type PipelineDeps } from './context.ts';
import type { ActiveRun } from './runs.ts';

interface HistoryRange {
  readonly channelId: string;
  readonly slices: readonly SliceRequest[];
}

function unreadThrough(range: HistoryRange): string {
  const last = range.slices.at(-1)!;
  return last.before ?? last.latest;
}

interface Continuation {
  readonly epoch: number;
  readonly capture: string;
  readonly startBound: string;
  readonly until: string;
  readonly pending: readonly HistoryRange[];
  readonly threads: readonly DiscoveredThread[];
}

export interface Discovery {
  readonly threads: readonly DiscoveredThread[];
  readonly unreadable: readonly string[];
  readonly capped: boolean;
  readonly coverageSince: string | null;
}

export function createDiscovery(deps: PipelineDeps) {
  const continuations = new Map<string, Continuation>();
  const scanStarts = new Map<string, string>();
  const channels = deps.sources.slack.channels.filter((channel) => channel.whitelisted);

  function ranges(since: string, until: string): HistoryRange[] {
    const slices = historySlices(since, until, deps.limits.slack.sliceHours);
    return slices.length ? channels.map(({ id }) => ({ channelId: id, slices })) : [];
  }

  async function read(since: string, until: string, slack: PipelineDeps['slack'], prior?: Continuation, check = () => {}) {
    const budget = createPageBudget(deps.limits.slack.pageCapPerRun);
    const start = historyStart(since, deps.limits.window.lookbackDays);
    const requests = [...(prior?.pending ?? [])];
    for (const newer of ranges(prior?.until ?? start, until)) {
      const adjacent = requests.findIndex((range) => range.channelId === newer.channelId && unreadThrough(range) === newer.slices[0]!.oldest);
      if (adjacent === -1) requests.push(newer);
      else requests[adjacent] = { ...newer, slices: [...requests[adjacent]!.slices, ...newer.slices] };
    }
    const threads = new Map(prior?.threads.map((thread) => [threadKey(thread.channelId, thread.rootTs), thread]));
    const unreadable: string[] = [];
    const pending: HistoryRange[] = [];
    let capped = false;
    async function readRange(range: HistoryRange) {
      check();
      if (unreadable.includes(range.channelId)) {
        pending.push(range);
        return;
      }
      if (budget.exhausted) {
        capped = true;
        pending.push(range);
        return;
      }
      // One Slack page can cover several adjacent slices. Translate its stopping
      // timestamp back into whole unread slices and a single partial slice.
      const combined = { oldest: range.slices[0]!.oldest, latest: unreadThrough(range) };
      const history = await scanHistory(slack, range.channelId, [combined], budget, check);
      check();
      for (const thread of selectWindowThreads(range.channelId, history.messages, since)) {
        threads.set(threadKey(thread.channelId, thread.rootTs), thread);
      }
      if (history.failure) {
        unreadable.push(range.channelId);
        pending.push(range);
        return;
      }
      const outcome = history.slices[0];
      if (outcome?.status === 'partial') {
        const slices = range.slices
          .filter((slice) => slice.oldest < outcome.position)
          .map((slice) => outcome.position < slice.latest ? { ...slice, before: outcome.position } : slice);
        if (slices.length) pending.push({ ...range, slices });
      }
      if (outcome?.status === 'unread') pending.push(range);
      capped ||= history.pageCapHit;
    }
    // Each channel keeps its own paging order and all histories draw from the same page budget.
    const distinctChannels = new Set(requests.map(({ channelId }) => channelId)).size === requests.length;
    if (deps.mode === 'live' && distinctChannels) {
      await settleAll(requests.map(readRange));
    } else {
      for (const range of requests) await readRange(range);
    }
    // Slices removed from pending were covered. A Partial can advertise a
    // covered suffix only if its lookback was covered too.
    const lastUnread = pending.map(unreadThrough).sort().at(-1);
    const afterUnread = lastUnread
      ? addDays(
          new Date(Date.parse(slackTsToIso(lastUnread)) + (lastUnread.endsWith('000') ? 0 : 1)).toISOString(),
          clampLookback(deps.limits.window.lookbackDays),
        )
      : since;
    const coverageSince = afterUnread >= until && lastUnread ? null : afterUnread > since ? afterUnread : since;
    return {
      threads: [...threads.values()], pending, capped, coverageSince,
      unreadable: unreadable.map((id) => channels.find((channel) => channel.id === id)!.name),
    };
  }

  return {
    read,
    scanSince: (personaId: string) => scanStarts.get(personaId),
    async forRun(run: ActiveRun, slack: PipelineDeps['slack']): Promise<Discovery> {
      const { window, taskId, kind, epoch } = run.snapshot;
      const { since, until } = window;
      const key = JSON.stringify([run.personaId, taskId, kind, window.kind, since]);
      const capture = canonicalJson(run.captured);
      const old = continuations.get(key);
      const prior = old?.epoch === epoch && old.capture === capture && old.until <= until ? old : undefined;
      const result = await read(since, until, slack, prior, () => run.check());
      run.check();
      run.onFinish = () => {
        const keep = result.pending.length > 0 && (result.capped || prior) && !run.reasons.has('newer_results_arrived');
        if (keep) continuations.set(key, { epoch, capture, until, startBound: prior?.startBound ?? until, pending: result.pending, threads: result.threads });
        else continuations.delete(key);
        if (kind === 'scan' && window.kind === 'automatic') {
          if (keep) scanStarts.set(run.personaId, since);
          else scanStarts.delete(run.personaId);
        }
      };
      run.continuationStartBound = prior?.startBound ?? null;
      return result;
    },
    reset() {
      continuations.clear();
      scanStarts.clear();
    },
  };
}

export function hasRepliesAfterWindow(thread: DiscoveredThread, until: string): boolean {
  return thread.latestReply !== null && thread.latestReply >= isoToSlackTs(until);
}

export function repliesInWindow<T extends { readonly ts: string }>(messages: readonly T[], since: string, until: string): T[] {
  const lower = isoToSlackTs(since);
  const upper = isoToSlackTs(until);
  return messages.slice(1).filter(({ ts }) => ts >= lower && ts < upper);
}
