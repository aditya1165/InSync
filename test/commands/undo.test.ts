// Undo-latest (plan §11 tests first "Undo"; D10, V-21, design §9 item 6): another persona's later action
// → CONFLICT showing it; repeated undo walks back to v1 (§14.4 command half); undoing a re-confirm brings
// "Changed since analysis" back (K-6); undo never moves current_version_id and skips system events.
import { describe, expect, it } from 'vitest';
import { CH, D, failure, harness, ok, REPLY, REPLY2, ROOT, SHA1 } from './harness.ts';



type H = ReturnType<typeof harness>;
const dec = (h: H) => h.row<{ current_version_id: number; human_version_id: number | null; human_status: string | null; human_by: string | null; version: number }>('SELECT * FROM decision');
const threadObs = (h: H) => h.row<{ id: number }>("SELECT id FROM source_observation WHERE subject_kind = 'slack_thread' ORDER BY observation_no DESC").id;
const set = (h: H, persona: string, status: 'confirmed' | 'unresolved' | 'not_a_decision' | 'superseded', supersededBy: string | null = null) => {
  const d = dec(h);
  return h.human.setDecisionStatus(h.ctx(persona), { decisionId: 'DEC-1', versionId: d.current_version_id, observationId: threadObs(h), status, supersededBy, expectedVersion: d.version });
};
const undo = (h: H, persona: string) => h.human.undo(h.ctx(persona), { entityType: 'decision', entityId: 'DEC-1', expectedVersion: dec(h).version });

describe('undo-latest on a decision', () => {
  it('restores the before-snapshot as a new version, and repeated undo walks back to v1', () => {
    const h = harness();
    h.decision();
    ok(set(h, 'alex', 'unresolved'));
    ok(set(h, 'alex', 'confirmed'));
    const v = dec(h).version;
    const first = ok(undo(h, 'alex'));
    expect(first.version).toBe(v + 1);
    expect(dec(h)).toMatchObject({ human_status: 'unresolved', human_by: 'alex' });
    ok(undo(h, 'alex'));
    expect(dec(h)).toMatchObject({ human_status: null, human_version_id: null, human_by: null });
    expect(failure(undo(h, 'alex')).code).toBe('NOT_FOUND');
  });

  it("another persona's later action → CONFLICT showing who and when (§14.4 command half)", () => {
    const h = harness();
    h.decision();
    ok(set(h, 'alex', 'unresolved'));
    h.clock.advance(2);
    ok(set(h, 'priya', 'confirmed'));
    const r = failure(undo(h, 'alex'));
    expect(r.code).toBe('CONFLICT');
    expect(r.current?.changedBy?.personaId).toBe('priya');
    expect(r.current?.changedAt).toBe(h.clock.now());
    expect(dec(h).human_status).toBe('confirmed');
  });

  it('a stale expectedVersion → CONFLICT', () => {
    const h = harness();
    h.decision();
    ok(set(h, 'alex', 'unresolved'));
    expect(failure(h.human.undo(h.ctx('alex'), { entityType: 'decision', entityId: 'DEC-1', expectedVersion: 0 })).code).toBe('CONFLICT');
  });

  it('skips system events and never moves current_version_id (V-21)', () => {
    const h = harness();
    h.decision();
    ok(set(h, 'alex', 'confirmed'));
    h.observeThread({ [ROOT]: D(1), [REPLY]: D(2), [REPLY2]: D(3) });
    ok(h.submit({ decisionReadings: [h.reading({ summary: 'Materially different' })] }));
    const current = dec(h).current_version_id;
    ok(undo(h, 'alex'));
    expect(dec(h)).toMatchObject({ current_version_id: current, human_status: null });
    expect(h.count('decision_version')).toBe(2);
  });

  it('undoing a re-confirm brings "Changed since analysis" back (K-6)', () => {
    const h = harness();
    h.decision();
    ok(set(h, 'alex', 'confirmed'));
    h.observeThread({ [ROOT]: D(1), [REPLY]: D(22) });
    ok(set(h, 'alex', 'confirmed'));
    expect(h.queries.getDecisionDetail('alex', 'DEC-1', h.clock.now())!.status.flags).toEqual([]);
    const current = dec(h).current_version_id;
    ok(undo(h, 'alex'));
    expect(h.queries.getDecisionDetail('alex', 'DEC-1', h.clock.now())!.status.flags).toEqual(['changed_since_analysis']);
    expect(dec(h).current_version_id).toBe(current);
    expect(dec(h).human_status).toBe('confirmed');
  });

  it('the undo row records the event it undoes', () => {
    const h = harness();
    h.decision();
    ok(set(h, 'alex', 'unresolved'));
    const target = h.row<{ id: number }>("SELECT id FROM audit_event WHERE actor = 'alex' ORDER BY id DESC").id;
    const r = ok(undo(h, 'alex'));
    expect(r.undoneEventId).toBe(target);
    expect(h.row('SELECT action, undoes_event_id FROM audit_event ORDER BY id DESC LIMIT 1')).toEqual({ action: 'undo', undoes_event_id: target });
  });
});

describe('undo on links and review items', () => {
  it('undoing a Reject that re-decided a confirmed link restores Confirmed, then Suggested', () => {
    const h = harness();
    h.decision();
    h.observePr(7, 'pr7');
    ok(h.submit({ linkJudgments: [{ channelId: CH, rootTs: ROOT, prNumber: 7, prHeadSha: SHA1, outcome: { kind: 'scored', confidence: 'medium', signals: ['endpoint_overlap', 'semantic_agreement'], rationale: 'r' } }] }));
    const l = () => h.row<{ id: number; state: string; version: number; decision_version_id: number }>('SELECT * FROM pr_link');
    const prObs = h.row<{ id: number }>("SELECT id FROM source_observation WHERE subject_kind = 'pr'").id;
    ok(h.human.reviewLink(h.ctx('alex'), { linkId: l().id, action: 'confirm', decisionVersionId: l().decision_version_id, threadObservationId: threadObs(h), prObservationId: prObs, expectedVersion: l().version }));
    h.observeThread({ [ROOT]: D(1), [REPLY]: D(2), [REPLY2]: D(3) });
    ok(h.submit({ decisionReadings: [h.reading({ summary: 'Materially different' })] }));
    ok(h.human.reviewLink(h.ctx('alex'), { linkId: l().id, action: 'reject', decisionVersionId: dec(h).current_version_id, threadObservationId: threadObs(h), prObservationId: prObs, expectedVersion: l().version }));
    ok(h.human.undo(h.ctx('alex'), { entityType: 'pr_link', entityId: String(l().id), expectedVersion: l().version }));
    expect(l().state).toBe('confirmed');
    ok(h.human.undo(h.ctx('alex'), { entityType: 'pr_link', entityId: String(l().id), expectedVersion: l().version }));
    expect(l().state).toBe('suggested');
  });

  it('undo of a Remind later restores Needs review', () => {
    const h = harness();
    h.mapping('cmp-a', [101]);
    h.observeComponent('cmp-a');
    h.observePr(7, 'pr7');
    ok(h.submit({ taskId: 101, assessments: [h.assessment({ prNumber: 7, componentId: 'cmp-a' })] }));
    const i = () => h.row<{ id: number; state: string; snooze_until: string | null; current_assessment_id: number; version: number }>('SELECT * FROM review_item');
    ok(h.human.reviewItemAction(h.ctx('alex'), { itemId: i().id, action: 'remind_later', assessmentId: i().current_assessment_id, remind: { preset: 'in_1_hour', timeZone: null }, expectedVersion: i().version }));
    expect(i().state).toBe('snoozed');
    ok(h.human.undo(h.ctx('alex'), { entityType: 'review_item', entityId: String(i().id), expectedVersion: i().version }));
    expect(i()).toMatchObject({ state: 'needs_review', snooze_until: null });
  });

  it('undo of an unknown entity → NOT_FOUND', () => {
    const h = harness();
    expect(failure(h.human.undo(h.ctx('alex'), { entityType: 'pr_link', entityId: '42', expectedVersion: 1 })).code).toBe('NOT_FOUND');
  });
});
