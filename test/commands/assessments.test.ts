// Assessments and reviews (plan §11 tests first): two PRs with identical patches keep separate
// assessments (§14.18); a fact-key change → Outdated, re-queue and "Updated since your review" (INV-23);
// the same fact key with a new prompt version regenerates the explanation and keeps the review state
// (OV4-9); a failed assessment is never reused (OV5-13); a stale assessmentId → CHANGED (§14.84, OV6-4).
import { describe, expect, it } from 'vitest';
import { impactCardSchema } from '#shared/dto/cards.ts';
import { D, failure, harness, ok, SHA2 } from './harness.ts';



type H = ReturnType<typeof harness>;
const item = (h: H, persona = 'alex', pr = 7) =>
  h.row<{ id: number; current_assessment_id: number; reviewed_assessment_id: number | null; state: string; outcome: string | null; updated_since_review: number; version: number }>(
    'SELECT * FROM review_item WHERE persona_id = ? AND pr_number = ?',
    persona,
    pr,
  );

function setup(h: H) {
  h.mapping('cmp-a', [101]);
  h.observeComponent('cmp-a');
  h.observePr(7, 'pr7-1');
  return ok(h.submit({ taskId: 101, assessments: [h.assessment({ prNumber: 7, componentId: 'cmp-a' })] }));
}

const confirm = (h: H, persona = 'alex') => {
  const i = item(h, persona);
  return h.human.reviewItemAction(h.ctx(persona), { itemId: i.id, action: 'confirm', assessmentId: i.current_assessment_id, remind: null, expectedVersion: i.version });
};

describe('identity (§14.18, D14)', () => {
  it('two PRs with identical patches (same fact key) keep separate assessments and review items', () => {
    const h = harness();
    h.mapping('cmp-a', [101]);
    h.observeComponent('cmp-a');
    h.observePr(7, 'pr7');
    h.observePr(8, 'pr8');
    const r = ok(h.submit({ taskId: 101, assessments: [h.assessment({ prNumber: 7, componentId: 'cmp-a', factKey: D(5) }), h.assessment({ prNumber: 8, componentId: 'cmp-a', factKey: D(5) })] }));
    expect(new Set(r.assessmentIds).size).toBe(2);
    expect(h.count('assessment')).toBe(2);
    expect(h.count('review_item')).toBe(2);
  });

  it('a review item is created Needs review for the run persona, pointing at the assessment', () => {
    const h = harness();
    const r = setup(h);
    expect(item(h)).toMatchObject({ state: 'needs_review', current_assessment_id: r.assessmentIds[0], updated_since_review: 0 });
    expect(h.count('review_item', "persona_id <> 'alex'")).toBe(0);
  });

  it('re-submitting the same fact key reuses the assessment and changes no review state', () => {
    const h = harness();
    const first = setup(h);
    ok(confirm(h));
    const again = ok(h.submit({ taskId: 101, assessments: [h.assessment({ prNumber: 7, componentId: 'cmp-a' })] }));
    expect(again.assessmentIds).toEqual(first.assessmentIds);
    expect(item(h)).toMatchObject({ state: 'resolved', outcome: 'confirmed', updated_since_review: 0 });
  });
});

describe('fact-key changes (INV-23, UD-9)', () => {
  it('a new fact key outdates the old assessment, re-queues a resolved item and marks it updated since review', () => {
    const h = harness();
    const first = setup(h);
    ok(confirm(h));
    h.observePr(7, 'pr7-2');
    const second = ok(h.submit({ taskId: 101, assessments: [h.assessment({ prNumber: 7, componentId: 'cmp-a', factKey: D(77), prHeadSha: SHA2 })] }));
    expect(h.row<{ status: string }>('SELECT status FROM assessment WHERE id = ?', first.assessmentIds[0]).status).toBe('outdated');
    expect(item(h)).toMatchObject({ state: 'needs_review', outcome: null, current_assessment_id: second.assessmentIds[0], updated_since_review: 1 });
  });

  it('an open item just moves its pointer', () => {
    const h = harness();
    setup(h);
    h.observePr(7, 'pr7-2');
    const second = ok(h.submit({ taskId: 101, assessments: [h.assessment({ prNumber: 7, componentId: 'cmp-a', factKey: D(77) })] }));
    expect(item(h)).toMatchObject({ state: 'needs_review', current_assessment_id: second.assessmentIds[0], updated_since_review: 0 });
  });

  it('the same fact key with a new prompt version regenerates the explanation and keeps the review state (OV4-9)', () => {
    const h = harness();
    const first = setup(h);
    ok(confirm(h));
    ok(h.submit({ taskId: 101, assessments: [h.assessment({ prNumber: 7, componentId: 'cmp-a', promptVersion: 'p2', explanation: 'A regenerated explanation.' })] }));
    const a = h.row<{ explanation: string; prompt_version: string; status: string }>('SELECT * FROM assessment WHERE id = ?', first.assessmentIds[0]);
    expect(a).toMatchObject({ explanation: 'A regenerated explanation.', prompt_version: 'p2', status: 'ready' });
    expect(item(h)).toMatchObject({ state: 'resolved', outcome: 'confirmed', updated_since_review: 0 });
  });

  it('a reused fact key with no new explanation keeps the stored one', () => {
    const h = harness();
    const first = setup(h);
    ok(h.submit({ taskId: 101, assessments: [h.assessment({ prNumber: 7, componentId: 'cmp-a', explanation: null })] }));
    expect(h.row<{ explanation: string }>('SELECT explanation FROM assessment WHERE id = ?', first.assessmentIds[0]).explanation).toMatch(/no longer carries/);
  });
});

describe('failed assessments (OV5-13)', () => {
  it('a failed assessment is never offered for reuse, and a later ready result regenerates it in place', () => {
    const h = harness();
    h.mapping('cmp-a', [101]);
    h.observeComponent('cmp-a');
    h.observePr(7, 'pr7');
    const failed = ok(h.submit({ taskId: 101, assessments: [h.assessment({ prNumber: 7, componentId: 'cmp-a', status: 'failed', explanation: null, uncertainReasons: ['explanation_invalid'] })] }));
    expect(h.queries.getReadyAssessment(7, 'cmp-a', D(107))).toBeNull();
    const card = h.queries.getCards('alex', 101, ['impact:7:cmp-a'], h.clock.now())[0]!;
    expect(card.allowedActions.map((a) => a.action)).toContain('retry_analysis');
    const ready = ok(h.submit({ taskId: 101, assessments: [h.assessment({ prNumber: 7, componentId: 'cmp-a' })] }));
    expect(ready.assessmentIds).toEqual(failed.assessmentIds);
    expect(h.queries.getReadyAssessment(7, 'cmp-a', D(107))).toMatchObject({ id: failed.assessmentIds[0], promptVersion: 'p1', model: 'fixture-model-1', hasExplanation: true });
  });
});

describe('review actions (SM-4, OV6-4)', () => {
  it('a stale assessmentId → CHANGED with nothing saved (§14.84 command half)', () => {
    const h = harness();
    const first = setup(h);
    h.observePr(7, 'pr7-2');
    ok(h.submit({ taskId: 101, assessments: [h.assessment({ prNumber: 7, componentId: 'cmp-a', factKey: D(77) })] }));
    const i = item(h);
    const r = failure(h.human.reviewItemAction(h.ctx('alex'), { itemId: i.id, action: 'confirm', assessmentId: first.assessmentIds[0]!, remind: null, expectedVersion: i.version }));
    expect(r.code).toBe('CHANGED');
    expect(item(h).state).toBe('needs_review');
  });

  it.each([
    ['confirm', 'confirmed'],
    ['not_relevant', 'not_relevant'],
    ['dismiss', 'dismissed'],
  ] as const)('%s resolves with outcome %s and records the reviewed assessment; Reopen returns it', (action, outcome) => {
    const h = harness();
    setup(h);
    const i = item(h);
    const saved = ok(h.human.reviewItemAction(h.ctx('alex'), { itemId: i.id, action, assessmentId: i.current_assessment_id, remind: null, expectedVersion: i.version }));
    expect(item(h)).toMatchObject({ state: 'resolved', outcome, reviewed_assessment_id: i.current_assessment_id });
    ok(h.human.reviewItemAction(h.ctx('alex'), { itemId: i.id, action: 'reopen', assessmentId: i.current_assessment_id, remind: null, expectedVersion: saved.version }));
    expect(item(h)).toMatchObject({ state: 'needs_review', outcome: null });
  });

  it('Reopen on an open item is refused', () => {
    const h = harness();
    setup(h);
    const i = item(h);
    expect(failure(h.human.reviewItemAction(h.ctx('alex'), { itemId: i.id, action: 'reopen', assessmentId: i.current_assessment_id, remind: null, expectedVersion: i.version })).code).toBe('VALIDATION');
  });

  it('two tasks share a PR and component: a card saved from task A after task B moved the item gets CHANGED', () => {
    const h = harness();
    h.mapping('cmp-a', [101, 102]);
    h.observeComponent('cmp-a');
    h.observePr(7, 'pr7-1');
    const a = ok(h.submit({ taskId: 101, assessments: [h.assessment({ prNumber: 7, componentId: 'cmp-a' })] }));
    h.observePr(7, 'pr7-2');
    ok(h.submit({ taskId: 102, assessments: [h.assessment({ prNumber: 7, componentId: 'cmp-a', factKey: D(77) })] }));
    const i = item(h);
    expect(failure(h.human.reviewItemAction(h.ctx('alex'), { itemId: i.id, action: 'confirm', assessmentId: a.assessmentIds[0]!, remind: null, expectedVersion: i.version })).code).toBe('CHANGED');
  });
});

describe('the impact card', () => {
  it('validates, shows the current assessment, and offers the four review actions', () => {
    const h = harness();
    const r = setup(h);
    h.prs.set(7, { title: 'Change the response', authorLogin: 'someone', updatedAt: h.clock.now(), headSha: 'a'.repeat(40) });
    const cards = h.queries.getCards('alex', 101, ['impact:7:cmp-a'], h.clock.now());
    expect(cards).toHaveLength(1);
    const card = impactCardSchema.parse(cards[0]);
    expect(card).toMatchObject({ cardId: 'impact:7:cmp-a', taskId: 101, evidenceState: 'available', epoch: 0 });
    expect(card.pr).toMatchObject({ number: 7, title: 'Change the response', state: 'open' });
    expect(card.impact.assessmentId).toBe(r.assessmentIds[0]);
    expect(card.review.state).toBe('needs_review');
    expect(card.allowedActions.filter((x) => x.enabled).map((x) => x.action)).toEqual(['confirm', 'not_relevant', 'remind_later', 'dismiss']);
  });

  it('an excluded PR (S-4 noise) gets an assessment but no review item', () => {
    const h = harness();
    h.mapping('cmp-a', [101]);
    h.observeComponent('cmp-a');
    h.observePr(7, 'pr7');
    ok(h.submit({ taskId: 101, assessments: [h.assessment({ prNumber: 7, componentId: 'cmp-a', relevance: { label: 'excluded', signals: [] } })] }));
    expect(h.count('assessment')).toBe(1);
    expect(h.count('review_item')).toBe(0);
  });
});
