// Command core (plan §11 tests first, "Core" and "Scoping"): one audit row per mutation in its
// transaction (INV-12); a stale epoch → RESET with nothing written (§14.13, INV-17); a stale version →
// CONFLICT with the current state; another persona's objects → NOT_FOUND with no audit row (§14.36, INV-32).
import { describe, expect, it } from 'vitest';
import { failure, harness, ok, RUN, SHA1 } from './harness.ts';



/** A persona's review item on PR 7 × cmp-a, with fresh evidence. */
function withImpact(h: ReturnType<typeof harness>, personaId = 'alex') {
  h.mapping('cmp-a', [101]);
  h.observeComponent('cmp-a');
  h.observePr(7, 'pr7-1');
  ok(h.submit({ personaId, taskId: 101, assessments: [h.assessment({ prNumber: 7, componentId: 'cmp-a' })] }));
  return h.row<{ id: number; current_assessment_id: number; version: number }>('SELECT id, current_assessment_id, version FROM review_item WHERE persona_id = ?', personaId);
}

describe('audit (INV-12)', () => {
  it('every human mutation writes exactly one audit row, in its transaction', () => {
    const h = harness();
    const before = h.count('audit_event');
    const created = ok(h.human.createMapping(h.ctx('alex'), { name: 'cmp-a', paths: ['src/a.ts'], endpoints: [{ method: 'GET', pathTemplate: '/a/{id}', responseIdentifiers: ['data'] }], taskIds: [101] }));
    expect(h.count('audit_event')).toBe(before + 1);
    ok(h.human.verifyMapping(h.ctx('alex'), { componentId: created.componentId, action: 'verify', expectedVersion: created.version }));
    expect(h.count('audit_event')).toBe(before + 2);
    const audit = h.row<{ actor: string; entity_type: string; entity_id: string; action: string }>('SELECT actor, entity_type, entity_id, action FROM audit_event ORDER BY id DESC LIMIT 1');
    expect(audit).toMatchObject({ actor: 'alex', entity_type: 'component', entity_id: 'cmp-a' });
  });

  it('a failed command leaves neither the mutation nor an audit row', () => {
    const h = harness();
    const created = h.mapping('cmp-a', [101]);
    const audits = h.count('audit_event');
    failure(h.human.verifyMapping(h.ctx('alex'), { componentId: created.componentId, action: 'verify', expectedVersion: created.version + 5 }));
    expect(h.count('audit_event')).toBe(audits);
    expect(h.row<{ mapping_status: string }>('SELECT mapping_status FROM component').mapping_status).toBe('not_verified');
  });

  it('a review action writes one audit row with before and after snapshots', () => {
    const h = harness();
    const item = withImpact(h);
    const audits = h.count('audit_event');
    ok(h.human.reviewItemAction(h.ctx('alex'), { itemId: item.id, action: 'confirm', assessmentId: item.current_assessment_id, remind: null, expectedVersion: item.version }));
    expect(h.count('audit_event')).toBe(audits + 1);
    const a = h.row<{ before_json: string; after_json: string }>('SELECT before_json, after_json FROM audit_event ORDER BY id DESC LIMIT 1');
    expect(JSON.parse(a.before_json)).toMatchObject({ state: 'needs_review' });
    expect(JSON.parse(a.after_json)).toMatchObject({ state: 'resolved', outcome: 'confirmed' });
  });
});

describe('epoch fence (§14.13 command half, INV-17)', () => {
  it('a human mutation with a stale epoch gets RESET and writes nothing', () => {
    const h = harness();
    const created = h.mapping('cmp-a', [101]);
    ok(h.admin.reset({ mode: 'fixture', variant: 'none', studyPersonaId: null }));
    const audits = h.count('audit_event');
    const r = failure(h.human.createMapping({ personaId: 'alex', epoch: 0 }, { name: 'cmp-b', paths: ['b.ts'], endpoints: [{ method: 'GET', pathTemplate: '/b', responseIdentifiers: ['x'] }], taskIds: [] }));
    expect(r.code).toBe('RESET');
    expect(h.count('component')).toBe(0);
    expect(h.count('audit_event')).toBe(audits);
    expect(created.componentId).toBe('cmp-a');
  });

  it('every system command with a stale epoch gets RESET and writes nothing', () => {
    const h = harness();
    ok(h.admin.reset({ mode: 'fixture', variant: 'none', studyPersonaId: null }));
    const stale = 0;
    expect(failure(h.pipeline.installObservation({ subject: { kind: 'pr', id: '7' }, epoch: stale, outcome: { kind: 'observed', fingerprint: 'x', expectedObservationNo: null, prState: 'open', baseRef: 'main', referencedThreads: [] } })).code).toBe('RESET');
    expect(
      failure(
        h.pipeline.beginRun({ runId: RUN(9), personaId: 'alex', taskId: 101, kind: 'catchup', windowKind: 'automatic', customSince: null, upperBound: h.clock.now(), epoch: stale, mode: 'fixture', variant: 'none' }),
      ).code,
    ).toBe('RESET');
    expect(failure(h.submit({ epoch: stale })).code).toBe('RESET');
    expect(h.count('source_observation')).toBe(0);
    expect(h.count('catchup_run')).toBe(0);
    expect(h.count('catchup_state')).toBe(0);
  });

  it('a second tab that echoes the old epoch after a reset is refused too', () => {
    const h = harness();
    const tab = h.ctx('alex');
    ok(h.admin.reset({ mode: 'fixture', variant: 'none', studyPersonaId: null }));
    expect(failure(h.human.recordStudyEvent({ ...tab, sessionId: 's1' }, { event: 'task_started', subjectIds: [] })).code).toBe('RESET');
  });
});

describe('optimistic concurrency', () => {
  it('a stale expectedVersion gets CONFLICT with the current version, who changed it and when', () => {
    const h = harness();
    const created = h.mapping('cmp-a', [101], 'priya');
    h.clock.advance(5);
    ok(h.human.verifyMapping(h.ctx('priya'), { componentId: 'cmp-a', action: 'verify', expectedVersion: created.version }));
    const r = failure(h.human.removeMapping(h.ctx('alex'), { componentId: 'cmp-a', expectedVersion: created.version }));
    expect(r.code).toBe('CONFLICT');
    expect(r.current?.version).toBe(created.version + 1);
    expect(r.current?.changedBy).toEqual({ personaId: 'priya', displayName: expect.any(String) });
    expect(r.current?.changedAt).toBe(h.clock.now());
  });
});

describe('owner scoping (§14.36 command half, INV-32)', () => {
  it("another persona's review item: action and undo → NOT_FOUND, with no audit row", () => {
    const h = harness();
    const item = withImpact(h, 'alex');
    const audits = h.count('audit_event');
    expect(failure(h.human.reviewItemAction(h.ctx('priya'), { itemId: item.id, action: 'confirm', assessmentId: item.current_assessment_id, remind: null, expectedVersion: item.version })).code).toBe('NOT_FOUND');
    ok(h.human.reviewItemAction(h.ctx('alex'), { itemId: item.id, action: 'confirm', assessmentId: item.current_assessment_id, remind: null, expectedVersion: item.version }));
    const audits2 = h.count('audit_event');
    expect(failure(h.human.undo(h.ctx('priya'), { entityType: 'review_item', entityId: String(item.id), expectedVersion: item.version + 1 })).code).toBe('NOT_FOUND');
    expect(h.count('audit_event')).toBe(audits2);
    expect(audits2).toBe(audits + 1);
  });

  it("another persona's run and saved view: finishRun → NOT_FOUND; the cards query shows only the viewer's items", () => {
    const h = harness();
    withImpact(h, 'alex');
    ok(h.pipeline.beginRun({ runId: RUN(1), personaId: 'alex', taskId: 101, kind: 'catchup', windowKind: 'automatic', customSince: null, upperBound: h.clock.now(), epoch: h.epoch(), mode: 'fixture', variant: 'none' }));
    const r = h.pipeline.finishRun({
      runId: RUN(1),
      personaId: 'priya',
      taskId: 101,
      epoch: h.epoch(),
      status: 'ready',
      cursor: { runKind: 'catchup', windowKind: 'automatic', fullCoverage: true, discarded: false, upperBound: h.clock.now(), continuationStartBound: null },
      coverage: { slackThreadsSince: null, knownThreads: null },
      view: { cardIds: [], pinnedAssessmentIds: [] },
      explainPin: null,
      partialReasons: [],
      stageTimingsMs: {},
      totals: {},
    });
    expect(failure(r).code).toBe('NOT_FOUND');
    expect(h.queries.getReviewQueue('priya', { tab: 'needs_review', type: 'all' }, h.clock.now()).items).toEqual([]);
    expect(h.queries.getCards('priya', 101, ['impact:7:cmp-a'], h.clock.now())).toEqual([]);
    expect(h.queries.getCatchupView('priya', 101, h.clock.now()).runId).toBeNull();
    expect(SHA1).toHaveLength(40);
  });
});
