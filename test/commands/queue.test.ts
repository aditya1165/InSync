// The typed review queue (plan §11 tests first "Queue"; design §4 projection, R2-9, V2-A, OV4-8,
// OV5-12, FR-RV-02, FR-RV-09): per-state counts with a per-type breakdown; a shared action updates both
// personas; Resolved membership; a non-material re-confirm changes no counts; uncertain items first; due
// snoozes flip on read; "tomorrow" uses the request's time zone.
import { describe, expect, it } from 'vitest';
import { reviewQueueItemSchema, queueCountsSchema } from '#shared/dto/queue.ts';
import { CH, D, harness, ok, REPLY, ROOT, SHA1 } from './harness.ts';



type H = ReturnType<typeof harness>;
const threadObs = (h: H) => h.row<{ id: number }>("SELECT id FROM source_observation WHERE subject_kind = 'slack_thread' ORDER BY observation_no DESC").id;
const prObs = (h: H) => h.row<{ id: number }>("SELECT id FROM source_observation WHERE subject_kind = 'pr' ORDER BY observation_no DESC").id;

/** One impact (alex), one link and one decision (shared). */
function world(h: H) {
  h.mapping('cmp-a', [101]);
  h.observeComponent('cmp-a');
  h.decision();
  h.observePr(7, 'pr7');
  ok(
    h.submit({
      taskId: 101,
      assessments: [h.assessment({ prNumber: 7, componentId: 'cmp-a' })],
      linkJudgments: [{ channelId: CH, rootTs: ROOT, prNumber: 7, prHeadSha: SHA1, outcome: { kind: 'scored', confidence: 'high', signals: ['explicit_reference'], rationale: 'r' } }],
    }),
  );
}
const q = (h: H, persona: string, tab: 'needs_review' | 'remind_later' | 'resolved' = 'needs_review', type: 'all' | 'impact' | 'link' | 'decision' = 'all') =>
  h.queries.getReviewQueue(persona, { tab, type }, h.clock.now());

describe('counts and membership', () => {
  it('per-state counts with a per-type breakdown; impacts are personal, links and decisions shared', () => {
    const h = harness();
    world(h);
    const alex = q(h, 'alex');
    queueCountsSchema.parse(alex.counts);
    expect(alex.counts.needs_review).toEqual({ all: 3, impact: 1, link: 1, decision: 1 });
    expect(q(h, 'priya').counts.needs_review).toEqual({ all: 2, impact: 0, link: 1, decision: 1 });
    for (const item of alex.items) reviewQueueItemSchema.parse(item);
    expect(alex.items.map((i) => i.type).sort()).toEqual(['decision', 'impact', 'link']);
  });

  it('filters by type within a tab', () => {
    const h = harness();
    world(h);
    expect(q(h, 'alex', 'needs_review', 'link').items.map((i) => i.type)).toEqual(['link']);
  });

  it('a shared action updates both personas; Resolved lists a confirmed link and a decision with a current human status (OV4-8)', () => {
    const h = harness();
    world(h);
    const l = h.row<{ id: number; version: number; decision_version_id: number }>('SELECT * FROM pr_link');
    ok(h.human.reviewLink(h.ctx('priya'), { linkId: l.id, action: 'confirm', decisionVersionId: l.decision_version_id, threadObservationId: threadObs(h), prObservationId: prObs(h), expectedVersion: l.version }));
    const d = h.row<{ current_version_id: number; version: number }>('SELECT * FROM decision');
    ok(h.human.setDecisionStatus(h.ctx('priya'), { decisionId: 'DEC-1', versionId: d.current_version_id, observationId: threadObs(h), status: 'confirmed', supersededBy: null, expectedVersion: d.version }));
    for (const persona of ['alex', 'priya']) {
      const counts = q(h, persona).counts;
      expect(counts.needs_review.link).toBe(0);
      expect(counts.needs_review.decision).toBe(0);
      expect(counts.resolved.link).toBe(1);
      expect(counts.resolved.decision).toBe(1);
    }
  });

  it('a non-material re-confirm changes no counts (OV5-12)', () => {
    const h = harness();
    world(h);
    const l = h.row<{ id: number; version: number; decision_version_id: number }>('SELECT * FROM pr_link');
    ok(h.human.reviewLink(h.ctx('alex'), { linkId: l.id, action: 'confirm', decisionVersionId: l.decision_version_id, threadObservationId: threadObs(h), prObservationId: prObs(h), expectedVersion: l.version }));
    const setConfirmed = () => {
      const d = h.row<{ current_version_id: number; version: number }>('SELECT * FROM decision');
      ok(h.human.setDecisionStatus(h.ctx('alex'), { decisionId: 'DEC-1', versionId: d.current_version_id, observationId: threadObs(h), status: 'confirmed', supersededBy: null, expectedVersion: d.version }));
    };
    setConfirmed();
    const before = q(h, 'priya').counts;
    h.observeThread({ [ROOT]: D(1), [REPLY]: D(22) });
    expect(q(h, 'priya').counts.needs_review.decision).toBe(1);
    setConfirmed();
    expect(q(h, 'priya').counts).toEqual(before);
  });
});

describe('snoozes (FR-RV-09, design §9 item 7)', () => {
  const remind = (h: H, preset: 'in_1_hour' | 'tomorrow_0900', timeZone: string | null) => {
    const i = h.row<{ id: number; current_assessment_id: number; version: number }>('SELECT * FROM review_item');
    return ok(h.human.reviewItemAction(h.ctx('alex'), { itemId: i.id, action: 'remind_later', assessmentId: i.current_assessment_id, remind: { preset, timeZone }, expectedVersion: i.version }));
  };

  it('Remind later moves the impact to the Remind later tab; it flips back to Needs review lazily once due', () => {
    const h = harness();
    world(h);
    remind(h, 'in_1_hour', null);
    expect(h.row<{ snooze_until: string }>('SELECT snooze_until FROM review_item').snooze_until).toBe('2026-11-30T10:00:00.000Z');
    expect(q(h, 'alex').counts.remind_later.impact).toBe(1);
    h.clock.advance(61);
    expect(q(h, 'alex').counts.needs_review.impact).toBe(1);
    expect(q(h, 'alex').counts.remind_later.impact).toBe(0);
    expect(h.row<{ state: string }>('SELECT state FROM review_item').state).toBe('snoozed');
  });

  it.each([
    ['UTC', '2026-12-01T09:00:00.000Z'],
    ['America/Los_Angeles', '2026-12-01T17:00:00.000Z'],
    ['Asia/Kolkata', '2026-12-01T03:30:00.000Z'],
  ])('"Tomorrow 9:00" in %s is 09:00 the next local day', (tz, expected) => {
    const h = harness();
    world(h);
    remind(h, 'tomorrow_0900', tz);
    expect(h.row<{ snooze_until: string }>('SELECT snooze_until FROM review_item').snooze_until).toBe(expected);
  });
});

describe('order', () => {
  it('uncertain items come first (FR-RV-02)', () => {
    const h = harness();
    world(h);
    h.observePr(8, 'pr8');
    ok(h.submit({ taskId: 101, assessments: [h.assessment({ prNumber: 8, componentId: 'cmp-a', uncertainReasons: ['uncited_read'], relevance: { label: 'relevance_uncertain', signals: [] } })] }));
    const items = q(h, 'alex', 'needs_review', 'impact').items;
    expect(items.map((i) => i.uncertain)).toEqual([true, false]);
    expect(items[0]!.type === 'impact' && items[0]!.item.pr.number).toBe(8);
  });

  it('a decision item routes to its thread detail, an impact to its Catch-up card', () => {
    const h = harness();
    world(h);
    const items = q(h, 'alex').items;
    expect(items.find((i) => i.type === 'decision')?.destination).toEqual({ screen: 'decisions', decisionId: 'DEC-1' });
    expect(items.find((i) => i.type === 'impact')?.destination).toEqual({ screen: 'catchup', taskId: 101, cardId: 'impact:7:cmp-a' });
  });
});
