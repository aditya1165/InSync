import type { Clock } from '#shared/clock.ts';
import type { LimitsConfig, RosterConfig, RulesConfig, SourceBlock } from '#shared/config.ts';
import type { AppMode } from '#shared/enums.ts';
import type { CapturedState, ObservationOutcome, PipelineCommands, SubjectRef, SuggestionBatch } from '../commands/pipeline-api.ts';
import type { LlmGateway } from '../llm/gateway.ts';
import type { Queries } from '../queries/api.ts';
import type { RawCache } from '../sources/cache.ts';
import { PAGE_CAP_CODE } from '../sources/errors.ts';
import { createWhitelist, createWindowGuard, guardPortsForRun, type WindowGuardInput } from '../sources/guards.ts';
import type { GitHubPort, SlackPort, SlackReplyWindow } from '../sources/ports.ts';
import type { UrlBuilders } from '../sources/urls.ts';
import type { ActiveRun } from './runs.ts';

export interface PipelineDeps {
  clock: Clock;
  mode?: AppMode;
  limits: LimitsConfig;
  roster: RosterConfig;
  rules: RulesConfig;
  sources: SourceBlock;
  github: GitHubPort;
  slack: SlackPort;
  urls: UrlBuilders;
  cache: RawCache;
  queries: Queries;
  commands: PipelineCommands;
  llm: LlmGateway;
}

/** Wait for sibling work to stop before the run can publish its terminal state. */
export async function settleAll<const T extends readonly unknown[]>(work: { readonly [K in keyof T]: Promise<T[K]> }): Promise<T> {
  return (await Promise.allSettled(work)).map((result) => {
    if (result.status === 'rejected') throw result.reason;
    return result.value;
  }) as unknown as T;
}

export function scopedSources(deps: PipelineDeps, scope: Pick<WindowGuardInput, 'window' | 'trackedPrs' | 'knownThreads' | 'pinnedRefs' | 'assigneeLogins'>) {
  const whitelist = createWhitelist(deps.sources);
  const guard = createWindowGuard({ ...scope, whitelist, lookbackDays: deps.limits.window.lookbackDays });
  return guardPortsForRun(deps, guard, whitelist);
}

type ObservationRead = Omit<Extract<ObservationOutcome, { kind: 'observed' }>, 'expectedObservationNo'>
  | Extract<ObservationOutcome, { kind: 'failed' | 'deleted' }>;

export async function observe<T extends ObservationRead>(
  deps: PipelineDeps, run: ActiveRun, subject: SubjectRef, fetch: () => Promise<T>,
  options: { affectsWindow?: boolean; onDeleted?: () => void; include?: (value: T) => boolean; replyWindow?: SlackReplyWindow;
    expected?: ReturnType<PipelineDeps['queries']['getCurrentObservation']> } = {},
): Promise<{ value: Extract<T, { kind: 'observed' }>; observationNo: number } | null> {
  run.check();
  const prior = options.expected === undefined ? deps.queries.getCurrentObservation(subject) : options.expected;
  const value = await fetch();
  run.check();
  if (options.include && !options.include(value)) return null;
  const window = options.replyWindow;
  if (value.kind === 'observed' && window) {
    const timestamps = Object.keys(prior?.messageDigests ?? {});
    const excludesNewerEvidence = timestamps.some((ts) => ts >= window.before);
    const excludesKnownEvidence = timestamps.some((ts) => ts < window.since && !(ts in (value.messageDigests ?? {})))
      && deps.queries.getKnownDecisionThreads().some(({ channelId, rootTs }) => subject.id === `${channelId}:${rootTs}`);
    if (excludesNewerEvidence || excludesKnownEvidence) {
      run.reasons.add('newer_results_arrived');
      return null;
    }
  }
  const outcome: ObservationOutcome = value.kind === 'observed' ? {
    kind: value.kind,
    fingerprint: value.fingerprint,
    expectedObservationNo: prior?.observationNo ?? null,
    ...(value.messageDigests ? { messageDigests: value.messageDigests } : {}),
    ...(value.prState ? { prState: value.prState } : {}),
    ...(value.prHeadSha ? { prHeadSha: value.prHeadSha } : {}),
    ...(value.baseRef ? { baseRef: value.baseRef } : {}),
    ...(value.referencedThreads ? { referencedThreads: value.referencedThreads } : {}),
  } : { kind: value.kind, code: value.code };
  const result = deps.commands.installObservation({ subject, epoch: run.snapshot.epoch, outcome, expected: prior });
  if (!result.ok || result.value.status === 'refused') {
    run.reasons.add('newer_results_arrived');
    return null;
  }
  if (value.kind === 'deleted') options.onDeleted?.();
  if (value.kind === 'failed' && options.affectsWindow !== false) {
    run.reasons.add(subject.kind !== 'slack_thread' ? 'github_unreachable' : value.code === PAGE_CAP_CODE ? 'slack_history_too_long' : 'slack_unreachable');
  }
  if (value.kind !== 'observed' || result.value.observationNo === null) return null;
  return { value: value as Extract<T, { kind: 'observed' }>, observationNo: result.value.observationNo };
}

export function publish(
  deps: PipelineDeps, run: ActiveRun,
  changes: Partial<Pick<SuggestionBatch, 'assessments' | 'decisionReadings' | 'linkJudgments' | 'mappingsOutdated'>>,
  observations: CapturedState['observations'] = [],
) {
  run.check();
  const result = deps.commands.submitSuggestions({
    actor: 'system',
    epoch: run.snapshot.epoch,
    batch: {
      runId: run.snapshot.runId, personaId: run.personaId, taskId: run.snapshot.taskId,
      captured: { ...run.captured, observations },
      assessments: [], decisionReadings: [], linkJudgments: [], mappingsOutdated: [],
      ...changes,
    },
  });
  if (!result.ok || !result.value.applied) {
    run.reasons.add('newer_results_arrived');
    return null;
  }
  return result.value;
}
