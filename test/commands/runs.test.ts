// beginRun and finishRun (plan §11 tests first "Cursor and view"): admission captures (design §5, V-17);
// the INV-22 matrix; a completed continuation moves the cursor to the starting run's bound (W1);
// last_view_json compare-and-swap (R2-8, V-19); the explain-run guard (OV-8, K-13).
import { describe, expect, it } from 'vitest';
import { catchupViewSchema } from '#shared/dto/runs.ts';
import type { FinishRunInput } from '../../server/commands/pipeline-api.ts';
import { failure, harness, ok, RUN } from './harness.ts';



type H = ReturnType<typeof harness>;
type Kind = 'catchup' | 'scan' | 'explain';

function begin(h: H, n: number, over: Partial<{ kind: Kind; windowKind: 'automatic' | 'custom'; customSince: string | null; taskId: number | null; personaId: string }> = {}) {
  return ok(
    h.pipeline.beginRun({
      runId: RUN(n),
      personaId: over.personaId ?? 'alex',
      taskId: over.taskId === undefined ? 101 : over.taskId,
      kind: over.kind ?? 'catchup',
      windowKind: over.windowKind ?? 'automatic',
      customSince: over.customSince ?? null,
      upperBound: h.clock.now(),
      epoch: h.epoch(),
      mode: 'fixture',
      variant: 'none',
    }),
  );
}

function finish(h: H, n: number, over: Partial<Omit<FinishRunInput, 'cursor'>> & { cursor?: Partial<FinishRunInput['cursor']> } = {}) {
  const run = h.row<{ upper_bound: string; kind: Kind; window_kind: 'automatic' | 'custom' }>('SELECT * FROM catchup_run WHERE id = ?', RUN(n));
  return h.pipeline.finishRun({
    runId: RUN(n),
    personaId: 'alex',
    taskId: 101,
    epoch: h.epoch(),
    status: 'ready',
    coverage: { slackThreadsSince: run.upper_bound, knownThreads: { refreshed: 3, total: 4 } },
    view: run.kind === 'catchup' ? { cardIds: [], pinnedAssessmentIds: [] } : null,
    explainPin: null,
    partialReasons: [],
    stageTimingsMs: { reading_sources: 12 },
    totals: { cards: 0 },
    ...over,
    cursor: { runKind: run.kind, windowKind: run.window_kind, fullCoverage: true, discarded: false, upperBound: run.upper_bound, continuationStartBound: null, ...over.cursor },
  });
}

const state = (h: H) => h.row<{ window_start: string | null; last_catchup_at: string | null; last_run_id: string | null; last_view_json: string | null }>('SELECT * FROM catchup_state');

describe('beginRun (design §5 admission)', () => {
  it('persists the first-run window start (now − default window) and captures mapping versions and the component-set digest', () => {
    const h = harness();
    h.mapping('cmp-a', [101]);
    const r = begin(h, 1);
    const expected = new Date(Date.parse(h.clock.now()) - 14 * 86_400_000).toISOString();
    expect(r.since).toBe(expected);
    expect(state(h).window_start).toBe(expected);
    expect(r.captured).toEqual({ mappingVersions: { 'cmp-a': 1 }, componentSetDigest: h.queries.getTaskContext(101).componentSetDigest });
    expect(h.row('SELECT status, kind, since, epoch FROM catchup_run')).toEqual({ status: 'running', kind: 'catchup', since: expected, epoch: 0 });
  });

  it('a later automatic run starts from the persisted window start, not from now', () => {
    const h = harness();
    const first = begin(h, 1);
    h.clock.advance(60 * 24);
    expect(begin(h, 2).since).toBe(first.since);
  });

  it('a custom range uses its date, and a first-ever custom run still persists window_start (R2-7, V-17)', () => {
    const h = harness();
    const custom = '2026-11-27T00:00:00.000Z';
    expect(begin(h, 1, { windowKind: 'custom', customSince: custom }).since).toBe(custom);
    expect(state(h).window_start).toBe(new Date(Date.parse(h.clock.now()) - 14 * 86_400_000).toISOString());
  });

  it('a scan captures nothing and creates no cursor', () => {
    const h = harness();
    expect(begin(h, 1, { kind: 'scan', taskId: null }).captured).toBeNull();
    expect(h.count('catchup_state')).toBe(0);
  });
});

describe('the cursor (INV-22 matrix; D13, R2-7, V6, W1)', () => {
  it('an automatic, fully covered Ready run with no discards moves window_start and last_catchup_at to its bound', () => {
    const h = harness();
    begin(h, 1);
    const bound = h.row<{ upper_bound: string }>('SELECT upper_bound FROM catchup_run').upper_bound;
    expect(ok(finish(h, 1)).cursorMovedTo).toBe(bound);
    expect(state(h)).toMatchObject({ window_start: bound, last_catchup_at: bound });
  });

  it.each([
    ['Partial', { status: 'partial' as const }],
    ['Failed', { status: 'failed' as const }],
    ['Superseded', { status: 'superseded' as const }],
    ['not fully covered', { cursor: { fullCoverage: false } }],
    ['with a discarded result', { cursor: { discarded: true } }],
  ])('a %s run keeps the cursor', (_name, over) => {
    const h = harness();
    const first = begin(h, 1);
    expect(ok(finish(h, 1, over)).cursorMovedTo).toBeNull();
    expect(state(h)).toMatchObject({ window_start: first.since, last_catchup_at: null });
  });

  it('a custom-range run never moves the cursor', () => {
    const h = harness();
    const first = begin(h, 1, { windowKind: 'custom', customSince: '2026-11-27T00:00:00.000Z' });
    expect(ok(finish(h, 1)).cursorMovedTo).toBeNull();
    expect(state(h).window_start).not.toBe(first.since);
    expect(state(h).last_catchup_at).toBeNull();
  });

  it('a run that completes a continuation moves the cursor to the bound of the run that began it (W1, UD-25)', () => {
    const h = harness();
    begin(h, 1);
    const u1 = h.clock.now();
    ok(finish(h, 1, { status: 'partial', cursor: { fullCoverage: false } }));
    h.clock.advance(30);
    begin(h, 2);
    expect(ok(finish(h, 2, { cursor: { continuationStartBound: u1 } })).cursorMovedTo).toBe(u1);
    expect(state(h).last_catchup_at).toBe(u1);
  });

  it('a scan or an explain run never moves the cursor', () => {
    const h = harness();
    begin(h, 1, { kind: 'scan', taskId: null });
    expect(ok(finish(h, 1, { taskId: null })).cursorMovedTo).toBeNull();
    begin(h, 2, { kind: 'explain' });
    expect(ok(finish(h, 2)).cursorMovedTo).toBeNull();
  });

  it('records the status, finish time, timings and totals on the run', () => {
    const h = harness();
    begin(h, 1);
    h.clock.advance(1);
    ok(finish(h, 1, { status: 'partial' }));
    const run = h.row<{ status: string; finished_at: string; stage_timings_json: string; totals_json: string }>('SELECT * FROM catchup_run');
    expect(run).toMatchObject({ status: 'partial', finished_at: h.clock.now() });
    expect(JSON.parse(run.stage_timings_json)).toEqual({ reading_sources: 12 });
  });
});

describe('the saved view (R2-8, V-19, OV-8)', () => {
  it('the newest catch-up saves its view, including an empty Partial run', () => {
    const h = harness();
    begin(h, 1);
    expect(ok(finish(h, 1, { status: 'partial' })).viewSaved).toBe(true);
    const view = catchupViewSchema.parse(h.queries.getCatchupView('alex', 101, h.clock.now()));
    expect(view).toMatchObject({ runId: RUN(1), status: 'partial', cards: [], epoch: 0 });
    expect(view.coverage?.labels.map((l) => l.key)).toEqual(['catchup.slack_coverage', 'catchup.known_threads']);
  });

  it('an older run that finishes after a newer one began never overwrites the view (compare-and-swap)', () => {
    const h = harness();
    begin(h, 1);
    h.clock.advance(1);
    begin(h, 2);
    ok(finish(h, 2));
    expect(ok(finish(h, 1)).viewSaved).toBe(false);
    expect(state(h).last_run_id).toBe(RUN(2));
  });

  it('a superseded run never saves its view', () => {
    const h = harness();
    begin(h, 1);
    expect(ok(finish(h, 1, { status: 'superseded' })).viewSaved).toBe(false);
    expect(state(h).last_run_id).toBeNull();
  });

  it('an explain run updates its card only while the catch-up it came from is still the displayed one (OV-8)', () => {
    const h = harness();
    h.mapping('cmp-a', [101]);
    h.observeComponent('cmp-a');
    h.observePr(7, 'pr7');
    const a = ok(h.submit({ taskId: 101, assessments: [h.assessment({ prNumber: 7, componentId: 'cmp-a' })] }));
    begin(h, 1);
    ok(finish(h, 1, { view: { cardIds: ['impact:7:cmp-a'], pinnedAssessmentIds: [a.assessmentIds[0]!] } }));
    begin(h, 2, { kind: 'explain' });
    expect(ok(finish(h, 2, { view: null, explainPin: { catchupRunId: RUN(1), cardId: 'impact:7:cmp-a', assessmentId: a.assessmentIds[0]! } })).viewSaved).toBe(true);
    begin(h, 3);
    ok(finish(h, 3));
    begin(h, 4, { kind: 'explain' });
    expect(ok(finish(h, 4, { view: null, explainPin: { catchupRunId: RUN(1), cardId: 'impact:7:cmp-a', assessmentId: a.assessmentIds[0]! } })).viewSaved).toBe(false);
    expect(state(h).last_run_id).toBe(RUN(3));
  });

  it('the saved view rebuilds its cards with the pinned assessments', () => {
    const h = harness();
    h.mapping('cmp-a', [101]);
    h.observeComponent('cmp-a');
    h.observePr(7, 'pr7');
    const a = ok(h.submit({ taskId: 101, assessments: [h.assessment({ prNumber: 7, componentId: 'cmp-a' })] }));
    begin(h, 1);
    ok(finish(h, 1, { view: { cardIds: ['impact:7:cmp-a'], pinnedAssessmentIds: [a.assessmentIds[0]!] } }));
    const view = catchupViewSchema.parse(h.queries.getCatchupView('alex', 101, h.clock.now()));
    expect(view.cards.map((c) => c.cardId)).toEqual(['impact:7:cmp-a']);
    expect(view.cards[0]!.kind === 'impact' && view.cards[0]!.impact.assessmentId).toBe(a.assessmentIds[0]);
  });

  it('finishRun for an unknown run → NOT_FOUND; a stale epoch → RESET', () => {
    const h = harness();
    begin(h, 1);
    expect(failure(h.pipeline.finishRun({ ...({} as FinishRunInput), runId: RUN(99), personaId: 'alex', taskId: 101, epoch: h.epoch(), status: 'ready', cursor: { runKind: 'catchup', windowKind: 'automatic', fullCoverage: true, discarded: false, upperBound: h.clock.now(), continuationStartBound: null }, coverage: { slackThreadsSince: null, knownThreads: null }, view: null, explainPin: null, stageTimingsMs: {}, totals: {} })).code).toBe('NOT_FOUND');
    ok(h.admin.reset({ mode: 'fixture', variant: 'none', studyPersonaId: null }));
    expect(failure(finish(h, 1, { epoch: 0 })).code).toBe('RESET');
  });
});
