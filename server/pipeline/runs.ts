import { randomUUID } from 'node:crypto';
import type { Clock } from '#shared/clock.ts';
import type { RunSnapshot } from '#shared/dto/runs.ts';
import { STAGES_BY_RUN_KIND, type PartialReason, type StageName } from '#shared/enums.ts';
import { label } from '#shared/vocabulary.ts';
import { partialNotice } from '../queries/runNotices.ts';
import type { CapturedState, FinishRunInput, PipelineCommands } from '../commands/pipeline-api.ts';
import type { Queries } from '../queries/api.ts';

type RunFocus = RunSnapshot['kind'];
type TerminalStatus = FinishRunInput['status'];

export class ActiveRun {
  readonly controller = new AbortController();
  readonly reasons = new Set<PartialReason>();
  limitedContext = false;
  retainWindow = false;
  continuationStartBound: string | null = null;
  explainPin: FinishRunInput['explainPin'] = null;
  onFinish?: () => void;
  readonly cardIds: string[] = [];
  readonly assessmentIds: number[] = [];
  readonly droppedExplanations = new Set<number>();
  readonly timings: Record<string, number> = {};
  private sinceStage = performance.now();

  readonly snapshot: RunSnapshot;
  readonly personaId: string;
  readonly captured: Omit<CapturedState, 'observations'>;

  constructor(snapshot: RunSnapshot, personaId: string, captured: Omit<CapturedState, 'observations'>) {
    this.snapshot = snapshot;
    this.personaId = personaId;
    this.captured = captured;
  }

  check(): void {
    this.controller.signal.throwIfAborted();
  }

  stage(name: StageName): void {
    this.check();
    this.finishStage('done');
    const stage = this.snapshot.stages.find((stage) => stage.name === name)!;
    stage.status = 'running';
    this.sinceStage = performance.now();
  }

  finishStage(status: 'done' | 'failed'): void {
    const active = this.snapshot.stages.find((stage) => stage.status === 'running');
    if (active) {
      this.timings[active.name] = Math.round(performance.now() - this.sinceStage);
      active.status = status;
    }
  }

  budgetPaused(): void {
    if (!this.snapshot.notices.some((notice) => notice.kind === 'budget_paused')) {
      this.snapshot.notices.push({ kind: 'budget_paused', label: label('budget.paused') });
    }
  }
}

export function createRunRegistry(deps: { clock: Clock; queries: Queries; commands: PipelineCommands; retainMinutes: number }) {
  const runs = new Map<string, ActiveRun>();
  const active = new Map<string, ActiveRun>();
  const pending = new Set<Promise<void>>();
  let closed = false;
  const keyFor = (run: ActiveRun) => JSON.stringify([run.personaId, run.snapshot.kind, run.snapshot.taskId]);
  function prune() {
    const cutoff = Date.parse(deps.clock.now()) - deps.retainMinutes * 60_000;
    for (const [id, run] of runs) {
      if (run.snapshot.finishedAt !== null && Date.parse(run.snapshot.finishedAt) <= cutoff) runs.delete(id);
    }
  }

  function finish(run: ActiveRun, status: TerminalStatus) {
    const snapshot = run.snapshot;
    if (snapshot.status !== 'running') return;
    const now = deps.clock.now();
    run.finishStage(status === 'failed' || status === 'aborted' || status === 'superseded' ? 'failed' : 'done');
    if (status === 'ready' || status === 'partial') {
      const done = snapshot.stages.at(-1)!;
      done.status = 'done';
    }
    snapshot.status = status;
    snapshot.finishedAt = now;
    const reasons = [...run.reasons];
    if (status === 'partial' && reasons.length > 0) {
      const next = snapshot.taskId === null ? null : snapshot.window.kind === 'custom'
        ? snapshot.window.since : deps.queries.getCursor(run.personaId, snapshot.taskId)?.windowStart ?? null;
      snapshot.notices.push(partialNotice(reasons, next));
    }
    const key = keyFor(run);
    if (active.get(key) === run) active.delete(key);
    if (deps.queries.getSettings().epoch !== snapshot.epoch) return;
    const result = deps.commands.finishRun({
      runId: snapshot.runId,
      personaId: run.personaId,
      taskId: snapshot.taskId,
      epoch: snapshot.epoch,
      status,
      cursor: { runKind: snapshot.kind, windowKind: snapshot.window.kind, upperBound: snapshot.window.until, fullCoverage: status === 'ready' && !run.retainWindow, discarded: run.reasons.has('newer_results_arrived'), continuationStartBound: run.continuationStartBound },
      coverage: snapshot.coverage,
      view: snapshot.taskId === null ? null : { cardIds: run.cardIds, pinnedAssessmentIds: run.assessmentIds, droppedExplanations: [...run.droppedExplanations] },
      explainPin: status === 'ready' || status === 'partial' ? run.explainPin : null,
      partialReasons: reasons,
      stageTimingsMs: run.timings,
      totals: { cards: run.cardIds.length, threads: snapshot.scan?.threadsRead ?? 0 },
    });
    if (!result.ok) snapshot.status = 'failed';
    else if (status === 'ready' || status === 'partial') run.onFinish?.();
  }

  return {
    start(
      personaId: string, taskId: number | null, kind: RunFocus, since: string | undefined, work: (run: ActiveRun) => Promise<void>,
      automaticSince?: string, explainWindow?: RunSnapshot['window'],
    ) {
      if (closed) throw new Error('The pipeline is closed.');
      prune();
      const settings = deps.queries.getSettings();
      const runId = randomUUID();
      const now = deps.clock.now();
      const windowKind = explainWindow?.kind ?? (since === undefined ? 'automatic' : 'custom');
      const upperBound = explainWindow?.until ?? now;
      const customSince = explainWindow?.since ?? (since === undefined ? automaticSince ?? null : new Date(since).toISOString());
      const admitted = deps.commands.beginRun({ ...settings, runId, personaId, taskId, kind, windowKind, customSince, upperBound });
      if (!admitted.ok) return admitted;
      const run = new ActiveRun({
        runId, kind, taskId, status: 'running', epoch: settings.epoch,
        stages: STAGES_BY_RUN_KIND[kind].map((name, i) => ({ name, label: label(`stage.${name}`), status: i === 0 ? 'running' : 'pending' })),
        cards: [], notices: [], window: { since: admitted.value.since, until: upperBound, kind: windowKind },
        coverage: { slackThreadsSince: null, knownThreads: null, labels: [] },
        scan: null, startedAt: now, finishedAt: null,
      }, personaId, admitted.value.captured ?? { mappingVersions: {}, componentSetDigest: null });
      const key = keyFor(run);
      const previous = active.get(key);
      if (previous) {
        previous.controller.abort();
        finish(previous, 'superseded');
      }
      active.set(key, run);
      runs.set(runId, run);
      const promise = new Promise<void>((resolve) => setImmediate(resolve)).then(async () => {
        if (run.controller.signal.aborted) return;
        try {
          await work(run);
          if (!run.controller.signal.aborted) {
            if (taskId !== null) {
              const latest = deps.queries.getTaskContext(taskId);
              if (latest.componentSetDigest !== run.captured.componentSetDigest || latest.components.some((component) =>
                run.captured.mappingVersions[component.id] !== component.mappingVersion)) run.reasons.add('newer_results_arrived');
            }
            finish(run, run.reasons.size === 0 && !run.limitedContext ? 'ready' : 'partial');
          }
        } catch {
          if (!run.controller.signal.aborted) finish(run, 'failed');
        }
      });
      pending.add(promise);
      void promise.then(() => pending.delete(promise), () => pending.delete(promise));
      return { ok: true, value: { runId } } as const;
    },
    snapshot(personaId: string, runId: string): RunSnapshot | null {
      prune();
      const run = runs.get(runId);
      if (!run || run.personaId !== personaId || run.snapshot.epoch !== deps.queries.getSettings().epoch) return null;
      return structuredClone(run.snapshot);
    },
    reset() {
      for (const run of active.values()) run.controller.abort();
      active.clear();
      runs.clear();
    },
    async close() {
      closed = true;
      for (const run of active.values()) {
        run.controller.abort();
        finish(run, 'aborted');
      }
      await Promise.allSettled(pending);
    },
  };
}
