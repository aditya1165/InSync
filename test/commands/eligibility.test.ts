// Eligibility (plan §11 tests first "Eligibility"; design §9 item 9; INV-26, V1-C, W2, OV4-10, OV4-14,
// OV5-3): every resolving command and Undo refuse on unavailable or expired evidence, through the same
// availability function the item DTO uses, and with zero source calls; Undo and Reopen back to Needs
// review or Suggested stay allowed.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CH, D, failure, harness, ok, ROOT, SHA1 } from './harness.ts';



type H = ReturnType<typeof harness>;

function impact(h: H) {
  h.mapping('cmp-a', [101]);
  h.observeComponent('cmp-a');
  h.observePr(7, 'pr7');
  ok(h.submit({ taskId: 101, assessments: [h.assessment({ prNumber: 7, componentId: 'cmp-a' })] }));
  return h.row<{ id: number; current_assessment_id: number; version: number }>('SELECT * FROM review_item');
}
const act = (h: H, action: 'confirm' | 'not_relevant' | 'dismiss' | 'remind_later' | 'reopen') => {
  const i = h.row<{ id: number; current_assessment_id: number; version: number }>('SELECT * FROM review_item');
  return h.human.reviewItemAction(h.ctx('alex'), { itemId: i.id, action, assessmentId: i.current_assessment_id, remind: action === 'remind_later' ? { preset: 'in_1_hour', timeZone: null } : null, expectedVersion: i.version });
};
const failPr = (h: H) => {
  h.clock.advance(1);
  ok(h.pipeline.installObservation({ subject: { kind: 'pr', id: '7' }, epoch: h.epoch(), outcome: { kind: 'failed', code: 'timeout' } }));
};

describe('impacts', () => {
  it.each(['confirm', 'not_relevant', 'dismiss'] as const)('%s is refused with EVIDENCE_UNAVAILABLE after a failed fetch, and the DTO agrees', (action) => {
    const h = harness();
    impact(h);
    failPr(h);
    const card = h.queries.getCards('alex', 101, ['impact:7:cmp-a'], h.clock.now())[0]!;
    expect(card.evidenceState).toBe('unavailable');
    expect(card.allowedActions.find((a) => a.action === action)).toMatchObject({ enabled: false, reason: 'evidence_unavailable' });
    expect(card.allowedActions.find((a) => a.action === 'retry_evidence')?.enabled).toBe(true);
    expect(failure(act(h, action)).code).toBe('EVIDENCE_UNAVAILABLE');
  });

  it('Remind later stays allowed while evidence is unavailable', () => {
    const h = harness();
    impact(h);
    failPr(h);
    ok(act(h, 'remind_later'));
  });

  it('expired evidence (older than the TTL) refuses resolving actions too (OV4-14)', () => {
    const h = harness({ limits: (l) => ({ ...l, evidence: { ttlMinutes: 15 } }) });
    impact(h);
    h.clock.advance(16);
    const card = h.queries.getCards('alex', 101, ['impact:7:cmp-a'], h.clock.now())[0]!;
    expect(card.evidenceState).toBe('expired');
    expect(card.allowedActions.find((a) => a.action === 'confirm')).toMatchObject({ enabled: false, reason: 'checking_evidence' });
    expect(failure(act(h, 'confirm')).code).toBe('EVIDENCE_UNAVAILABLE');
  });

  it('a thread the PR references that was never fetched (S-3) makes the impact unavailable (OV5-3, X-5)', () => {
    const h = harness();
    h.mapping('cmp-a', [101]);
    h.observeComponent('cmp-a');
    h.observePr(7, 'pr7', { referencedThreads: [{ channelId: 'C0NOTLISTD', rootTs: ROOT }] });
    ok(h.submit({ taskId: 101, assessments: [h.assessment({ prNumber: 7, componentId: 'cmp-a' })] }));
    expect(failure(act(h, 'confirm')).code).toBe('EVIDENCE_UNAVAILABLE');
  });

  it('Reopen (back to Needs review) and an Undo that returns to Needs review stay allowed (V1-C); an Undo restoring Resolved waits', () => {
    const h = harness();
    impact(h);
    ok(act(h, 'confirm'));
    failPr(h);
    const i = h.row<{ id: number; version: number }>('SELECT * FROM review_item');
    ok(h.human.undo(h.ctx('alex'), { entityType: 'review_item', entityId: String(i.id), expectedVersion: i.version }));
    expect(h.row<{ state: string }>('SELECT state FROM review_item').state).toBe('needs_review');
    expect(failure(act(h, 'confirm')).code).toBe('EVIDENCE_UNAVAILABLE');
  });

  it('an Undo that would restore a resolved state waits for evidence', () => {
    const h = harness();
    impact(h);
    ok(act(h, 'confirm'));
    ok(act(h, 'reopen'));
    failPr(h);
    const i = h.row<{ id: number; version: number }>('SELECT * FROM review_item');
    expect(failure(h.human.undo(h.ctx('alex'), { entityType: 'review_item', entityId: String(i.id), expectedVersion: i.version })).code).toBe('EVIDENCE_UNAVAILABLE');
    expect(h.row<{ state: string }>('SELECT state FROM review_item').state).toBe('needs_review');
  });

});

describe('links and decisions', () => {
  function link(h: H) {
    h.decision();
    h.observePr(7, 'pr7');
    ok(h.submit({ linkJudgments: [{ channelId: CH, rootTs: ROOT, prNumber: 7, prHeadSha: SHA1, outcome: { kind: 'scored', confidence: 'high', signals: ['explicit_reference'], rationale: 'r' } }] }));
    return h.row<{ id: number; version: number; decision_version_id: number }>('SELECT * FROM pr_link');
  }
  const ids = (h: H) => ({
    threadObservationId: h.row<{ id: number }>("SELECT id FROM source_observation WHERE subject_kind = 'slack_thread' ORDER BY observation_no DESC").id,
    prObservationId: h.row<{ id: number }>("SELECT id FROM source_observation WHERE subject_kind = 'pr' ORDER BY observation_no DESC").id,
  });

  it('Confirm link and Reject are refused after a failed PR fetch, with the same actions the DTO shows (W2)', () => {
    const h = harness();
    const l = link(h);
    failPr(h);
    const dto = h.queries.listLinks('alex', h.clock.now())[0]!;
    expect(dto.evidenceState).toBe('unavailable');
    expect(dto.allowedActions.filter((a) => a.action === 'confirm_link' || a.action === 'reject_link').every((a) => !a.enabled)).toBe(true);
    for (const action of ['confirm', 'reject'] as const) {
      expect(failure(h.human.reviewLink(h.ctx('alex'), { linkId: l.id, action, decisionVersionId: l.decision_version_id, ...ids(h), expectedVersion: l.version })).code).toBe('EVIDENCE_UNAVAILABLE');
    }
  });

  it('Undo of a Confirm link (back to Suggested) stays allowed while evidence is unavailable', () => {
    const h = harness();
    const l = link(h);
    const saved = ok(h.human.reviewLink(h.ctx('alex'), { linkId: l.id, action: 'confirm', decisionVersionId: l.decision_version_id, ...ids(h), expectedVersion: l.version }));
    failPr(h);
    ok(h.human.undo(h.ctx('alex'), { entityType: 'pr_link', entityId: String(l.id), expectedVersion: saved.version }));
    expect(h.row<{ state: string }>('SELECT state FROM pr_link').state).toBe('suggested');
  });

  it('Set status is refused after a failed thread fetch', () => {
    const h = harness();
    h.decision();
    h.clock.advance(1);
    ok(h.pipeline.installObservation({ subject: { kind: 'slack_thread', id: `${CH}:${ROOT}` }, epoch: h.epoch(), outcome: { kind: 'failed', code: 'channel_not_found' } }));
    const d = h.row<{ current_version_id: number; version: number }>('SELECT * FROM decision');
    const r = h.human.setDecisionStatus(h.ctx('alex'), { decisionId: 'DEC-1', versionId: d.current_version_id, observationId: h.row<{ id: number }>("SELECT id FROM source_observation WHERE subject_kind = 'slack_thread'").id, status: 'confirmed', supersededBy: null, expectedVersion: d.version });
    expect(failure(r).code).toBe('EVIDENCE_UNAVAILABLE');
    expect(h.queries.getDecisionDetail('alex', 'DEC-1', h.clock.now())!.allowedActions.find((a) => a.action === 'set_status')).toMatchObject({ enabled: false, reason: 'evidence_unavailable' });
    expect(D(1)).toHaveLength(64);
  });
});

describe('zero source calls (INV-26)', () => {
  it('no command module imports sources/ or llm/, so a command cannot call a source', () => {
    const dir = join(import.meta.dirname, '../../server/commands');
    const files = (d: string): string[] => readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? files(join(d, n)) : n.endsWith('.ts') ? [join(d, n)] : []));
    for (const f of files(dir)) expect(readFileSync(f, 'utf8'), f).not.toMatch(/from ['"][^'"]*\/(sources|llm|pipeline)\//);
  });
});
