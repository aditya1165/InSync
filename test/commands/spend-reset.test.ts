// Spend ledger (plan §11 tests first "Spend"; §14.37 ledger half; R2-12, V-23, INV-31) and reset
// ("Reset"; design §9 item 5; INV-18, FR-EV-04, A-7).
import { describe, expect, it } from 'vitest';
import type { Baseline } from '#shared/baseline.ts';
import { fixtureTs } from '#shared/fixtures/time.ts';
import type { ReserveSpendInput } from '../../server/commands/spend-api.ts';
import { TABLE_CLASSES } from '../../server/store/tableClasses.ts';
import { CH, D, emptyBaseline, failure, harness, ok, RUN } from './harness.ts';



const attempt = (cost: number): ReserveSpendInput => ({ runId: null, purpose: 'explain_impact', model: 'fixture-model-1', maxInputTokens: 8000, maxOutputTokens: 300, reservedMaxCost: cost });

describe('spend (R2-12, INV-31)', () => {
  it('reserves while settled + outstanding + this attempt stay within the cap, and refuses past it', () => {
    const h = harness({ limits: (l) => ({ ...l, spend: { dailyCapUsd: 1 } }) });
    const results = Array.from({ length: 12 }, () => ok(h.spend.reserveSpend(attempt(0.1))));
    expect(results.filter((r) => r.reserved)).toHaveLength(10);
    expect(results.at(-1)).toEqual({ reserved: false, reason: 'daily_cap' });
    const today = h.queries.getSpendToday();
    expect(today.settledUsd + today.reservedUsd).toBeLessThanOrEqual(1);
  });

  it('settling replaces the reservation with the actual cost, freeing headroom', () => {
    const h = harness({ limits: (l) => ({ ...l, spend: { dailyCapUsd: 1 } }) });
    const r = ok(h.spend.reserveSpend(attempt(0.9)));
    expect(ok(h.spend.reserveSpend(attempt(0.2))).reserved).toBe(false);
    if (!r.reserved) throw new Error('expected a reservation');
    ok(h.spend.settleSpend({ ledgerId: r.ledgerId, inputTokens: 100, outputTokens: 20, actualCost: 0.05, latencyMs: 700, outcome: 'ok' }));
    expect(h.queries.getSpendToday()).toEqual({ settledUsd: 0.05, reservedUsd: 0 });
    expect(ok(h.spend.reserveSpend(attempt(0.2))).reserved).toBe(true);
  });

  it('a second settle of the same attempt is refused', () => {
    const h = harness();
    const r = ok(h.spend.reserveSpend(attempt(0.01)));
    if (!r.reserved) throw new Error('expected a reservation');
    const settle = { ledgerId: r.ledgerId, inputTokens: 1, outputTokens: 1, actualCost: 0.001, latencyMs: 1, outcome: 'ok' as const };
    ok(h.spend.settleSpend(settle));
    expect(failure(h.spend.settleSpend(settle)).code).toBe('VALIDATION');
    expect(failure(h.spend.settleSpend({ ...settle, ledgerId: 999 })).code).toBe('NOT_FOUND');
  });

  it('an attempt never settled (crash after dispatch) counts against its own day only, across a reset (V-23)', () => {
    const h = harness({ limits: (l) => ({ ...l, spend: { dailyCapUsd: 1 } }) });
    ok(h.spend.reserveSpend({ ...attempt(0.8), runId: RUN(1) }));
    ok(h.admin.reset({ mode: 'fixture', variant: 'none', studyPersonaId: null }));
    expect(h.count('llm_ledger')).toBe(1);
    expect(h.queries.getSpendToday().reservedUsd).toBe(0.8);
    expect(ok(h.spend.reserveSpend(attempt(0.3))).reserved).toBe(false);
    h.clock.set('2026-12-01T00:00:01.000Z');
    expect(h.queries.getSpendToday()).toEqual({ settledUsd: 0, reservedUsd: 0 });
    expect(ok(h.spend.reserveSpend(attempt(0.3))).reserved).toBe(true);
  });

  it('a refused reservation writes no ledger row', () => {
    const h = harness({ limits: (l) => ({ ...l, spend: { dailyCapUsd: 0 } }) });
    expect(ok(h.spend.reserveSpend(attempt(0.01))).reserved).toBe(false);
    expect(h.count('llm_ledger')).toBe(0);
  });
});

describe('reset (design §9 item 5, INV-18)', () => {
  const RESET_AT = '2026-11-30T09:00:00.000Z';
  const ref = (offsetMinutes: number, seq = 0) => ({ offsetMinutes, seq });
  const baseline = (): Baseline => ({
    mode: 'fixture',
    components: [
      { id: 'cmp-a', name: 'Component A', paths: ['src/a.ts'], endpoints: [{ method: 'GET', pathTemplate: '/a/{id}', responseIdentifiers: ['data'] }], mappingVersion: 2, verified: { by: 'priya', atOffsetMinutes: -600 } },
    ],
    taskComponents: [{ taskId: 101, componentId: 'cmp-a' }],
    observations: [
      { kind: 'slack_thread', key: 'T1', channelId: CH, root: ref(-120), fingerprint: D(11), messageDigests: [{ message: ref(-120), digest: D(1) }, { message: ref(-110, 1), digest: D(2) }], observedAtOffsetMinutes: -5 },
      { kind: 'pr', key: 'PR7', number: 7, fingerprint: D(12), prState: 'open', baseRef: 'main', referencedThreads: [{ channelId: CH, root: ref(-120) }], observedAtOffsetMinutes: -5 },
    ],
    decisions: [
      {
        id: 'DEC-1',
        channelId: CH,
        root: ref(-120),
        versions: [
          { versionNo: 1, summary: 'Seeded decision', aiStatus: 'likely_agreed', evidence: [{ message: ref(-120), role: 'proposal', digest: D(1) }, { message: ref(-110, 1), role: 'agreement', digest: D(2) }], observationKey: 'T1', promptVersion: 'p1', createdBy: 'ai_reread', createdAtOffsetMinutes: -60 },
        ],
        human: { status: 'confirmed', by: 'priya', atOffsetMinutes: -30, versionNo: 1, supersededBy: null },
      },
    ],
  });

  it('clears the app tables, loads the baseline and increments the epoch in one transaction; ops tables survive (app_setting holds the new epoch, mode and variant)', () => {
    const h = harness({ baseline: () => baseline() });
    h.clock.set(RESET_AT);
    h.mapping('cmp-x', [999]);
    ok(h.spend.reserveSpend(attempt(0.01)));
    ok(h.human.recordStudyEvent({ ...h.ctx('alex'), sessionId: 's1' }, { event: 'task_started', subjectIds: ['101'] }));
    ok(h.pipeline.beginRun({ runId: RUN(1), personaId: 'alex', taskId: 101, kind: 'catchup', windowKind: 'automatic', customSince: null, upperBound: RESET_AT, epoch: h.epoch(), mode: 'fixture', variant: 'none' }));
    const opsBefore = Object.entries(TABLE_CLASSES).filter(([t, c]) => c === 'ops' && t !== 'app_setting').map(([t]) => [t, h.count(t)]);
    const r = ok(h.admin.reset({ mode: 'fixture', variant: '5a', studyPersonaId: 'alex' }));
    expect(r.epoch).toBe(1);
    expect(h.onReset).toHaveBeenCalledWith(1);
    expect(h.count('component', "id = 'cmp-x'")).toBe(0);
    expect(h.count('audit_event')).toBe(0);
    expect(Object.entries(TABLE_CLASSES).filter(([t, c]) => c === 'ops' && t !== 'app_setting').map(([t]) => [t, h.count(t)])).toEqual(opsBefore);
    expect(h.row<{ status: string }>('SELECT status FROM catchup_run').status).toBe('aborted');
    expect(h.queries.getSettings()).toEqual({ mode: 'fixture', variant: '5a', epoch: 1, studyPersonaId: 'alex' });
    const comp = h.queries.getTaskContext(101).components[0]!;
    expect(comp).toMatchObject({ id: 'cmp-a', mappingVersion: 2, verified: true });
    const rootTs = fixtureTs(RESET_AT, ref(-120));
    const thread = h.queries.getCurrentObservation({ kind: 'slack_thread', id: `${CH}:${rootTs}` })!;
    expect(thread.messageDigests).toEqual({ [rootTs]: D(1), [fixtureTs(RESET_AT, ref(-110, 1))]: D(2) });
    expect(h.queries.getCurrentObservation({ kind: 'pr', id: '7' })?.referencedThreads).toEqual([{ channelId: CH, rootTs }]);
    const detail = h.queries.getDecisionDetail('alex', 'DEC-1', h.clock.now())!;
    expect(detail.status).toMatchObject({ sm: 'confirmed', flags: [] });
    expect(detail.rootTs).toBe(rootTs);
  });

  it('a mode or variant change is a reset: the epoch increments every time (FR-EV-04)', () => {
    const h = harness();
    expect(ok(h.admin.reset({ mode: 'fixture', variant: '5b', studyPersonaId: null })).epoch).toBe(1);
    expect(ok(h.admin.reset({ mode: 'fixture', variant: 'none', studyPersonaId: null })).epoch).toBe(2);
    expect(h.queries.getAdminState()).toMatchObject({ mode: 'fixture', variant: 'none', epoch: 2, studyPersonaId: null, availableModes: ['fixture'] });
  });

  it('a baseline that does not match the frozen format fails the reset and changes nothing', () => {
    const h = harness({ baseline: () => ({ ...emptyBaseline(), components: [{ id: 'Bad Id' }] }) });
    h.mapping('cmp-a', [101]);
    const r = h.admin.reset({ mode: 'fixture', variant: 'none', studyPersonaId: null });
    expect(failure(r).code).toBe('VALIDATION');
    expect(h.count('component')).toBe(1);
    expect(h.queries.getSettings().epoch).toBe(0);
    expect(h.onReset).not.toHaveBeenCalled();
  });
});
