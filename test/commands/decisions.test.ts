// Decisions (SM-1; plan §11 tests first "Decisions"): identity by (channel, root_ts) (§14.2 command half,
// INV-21); a materially different reading is a pending version and the human status stays on its version
// (§14.29 command half, R2-1); stale bindings → CHANGED (OV-4); Superseded needs supersededBy
// (§14.58 command half, OV4-15); OV6-9's offered statuses; re-confirm and reaffirm (V3, UD-28).
import { describe, expect, it } from 'vitest';
import { decisionDetailSchema, decisionListItemSchema } from '#shared/dto/decisions.ts';
import { CH, D, failure, harness, ok, REPLY, REPLY2, ROOT } from './harness.ts';



type H = ReturnType<typeof harness>;
const dec = (h: H, id = 'DEC-1') =>
  h.row<{ current_version_id: number; human_version_id: number | null; human_status: string | null; human_by: string | null; superseded_by: string | null; version: number }>(
    'SELECT * FROM decision WHERE id = ?',
    id,
  );
const obsId = (h: H, rootTs = ROOT) => h.row<{ id: number }>('SELECT id FROM source_observation WHERE subject_id = ? ORDER BY observation_no DESC LIMIT 1', `${CH}:${rootTs}`).id;
const setStatus = (h: H, persona: string, status: 'confirmed' | 'unresolved' | 'not_a_decision' | 'superseded', over: Partial<{ versionId: number; observationId: number; supersededBy: string | null; expectedVersion: number; id: string }> = {}) => {
  const d = dec(h, over.id ?? 'DEC-1');
  return h.human.setDecisionStatus(h.ctx(persona), {
    decisionId: over.id ?? 'DEC-1',
    versionId: over.versionId ?? d.current_version_id,
    observationId: over.observationId ?? obsId(h),
    status,
    supersededBy: over.supersededBy ?? null,
    expectedVersion: over.expectedVersion ?? d.version,
  });
};
const offered = (h: H, persona = 'alex') =>
  h.queries.getDecisionDetail(persona, 'DEC-1', h.clock.now())!.allowedActions.find((a) => a.action === 'set_status')?.options ?? null;

describe('identity (§14.2 command half, INV-21)', () => {
  it('a re-read of the same (channel, root_ts) keeps DEC-n and the human status, with no duplicate', () => {
    const h = harness();
    h.decision();
    ok(setStatus(h, 'alex', 'confirmed'));
    h.observeThread({ [ROOT]: D(1), [REPLY]: D(2), [REPLY2]: D(3) });
    ok(h.submit({ decisionReadings: [h.reading()] }));
    expect(h.count('decision')).toBe(1);
    expect(h.row<{ id: string }>('SELECT id FROM decision').id).toBe('DEC-1');
    expect(dec(h).human_status).toBe('confirmed');
  });

  it('a new thread gets the next DEC number', () => {
    const h = harness();
    h.decision();
    h.decision({ rootTs: '1764490500.000100', evidence: [{ ts: '1764490500.000100', role: 'proposal', digest: D(9) }] }, { '1764490500.000100': D(9) });
    expect(h.rows('SELECT id FROM decision ORDER BY seq').map((r) => r.id)).toEqual(['DEC-1', 'DEC-2']);
  });

  it('a non-material re-read creates no version', () => {
    const h = harness();
    h.decision();
    h.observeThread({ [ROOT]: D(1), [REPLY]: D(2), [REPLY2]: D(3) });
    ok(h.submit({ decisionReadings: [h.reading()] }));
    expect(h.count('decision_version')).toBe(1);
  });
});

describe('the R2-1 P0 (§14.29 command half)', () => {
  it('a materially different reading creates a pending version; the human status stays on its version', () => {
    const h = harness();
    const first = h.decision();
    ok(setStatus(h, 'alex', 'confirmed'));
    h.observeThread({ [ROOT]: D(1), [REPLY]: D(2), [REPLY2]: D(3) });
    ok(h.submit({ decisionReadings: [h.reading({ summary: 'Keep the old field instead', aiStatus: 'unresolved', evidence: [{ ts: REPLY2, role: 'change', digest: D(3) }] })] }));
    const d = dec(h);
    expect(d.current_version_id).not.toBe(first.current_version_id);
    expect(d.human_version_id).toBe(first.current_version_id);
    expect(d.human_status).toBe('confirmed');
    expect(d.human_by).toBe('alex');
    const v2 = h.row<{ material_change_from: number; created_by: string }>('SELECT * FROM decision_version WHERE id = ?', d.current_version_id);
    expect(v2).toMatchObject({ material_change_from: first.current_version_id, created_by: 'ai_reread' });
    const detail = decisionDetailSchema.parse(h.queries.getDecisionDetail('priya', 'DEC-1', h.clock.now()));
    expect(detail.status.sm).toBe('candidate');
    expect(detail.status.flags).toEqual(['changed_since_confirmed']);
    expect(detail.readings.earlier?.versionId).toBe(first.current_version_id);
    expect(detail.readings.earlier?.humanStatus).toBe('confirmed');
    expect(detail.readings.current.humanStatus).toBeNull();
  });

  it('B is confirmed only after a new action on B; A keeps its verifier', () => {
    const h = harness();
    const first = h.decision();
    ok(setStatus(h, 'alex', 'confirmed'));
    h.observeThread({ [ROOT]: D(1), [REPLY]: D(2), [REPLY2]: D(3) });
    ok(h.submit({ decisionReadings: [h.reading({ summary: 'Different', aiStatus: 'unresolved' })] }));
    ok(setStatus(h, 'priya', 'confirmed'));
    const d = dec(h);
    expect(d.human_version_id).toBe(d.current_version_id);
    expect(d.human_by).toBe('priya');
    const history = h.rows<{ actor: string; after_json: string }>("SELECT actor, after_json FROM audit_event WHERE entity_type = 'decision' AND actor <> 'system' ORDER BY id");
    expect(JSON.parse(history[0]!.after_json)).toMatchObject({ humanVersionId: first.current_version_id, humanBy: 'alex' });
  });
});

describe('bindings (OV-4, INV-29)', () => {
  it('a stale versionId gets CHANGED and nothing is saved', () => {
    const h = harness();
    const first = h.decision();
    h.observeThread({ [ROOT]: D(1), [REPLY]: D(2), [REPLY2]: D(3) });
    ok(h.submit({ decisionReadings: [h.reading({ summary: 'Changed reading' })] }));
    const audits = h.count('audit_event');
    const r = failure(setStatus(h, 'alex', 'confirmed', { versionId: first.current_version_id }));
    expect(r.code).toBe('CHANGED');
    expect(dec(h).human_status).toBeNull();
    expect(h.count('audit_event')).toBe(audits);
  });

  it('a stale observationId gets CHANGED and nothing is saved', () => {
    const h = harness();
    h.decision();
    const shown = obsId(h);
    h.observeThread({ [ROOT]: D(1), [REPLY]: D(22) });
    const r = failure(setStatus(h, 'alex', 'confirmed', { observationId: shown }));
    expect(r.code).toBe('CHANGED');
    expect(dec(h).human_status).toBeNull();
  });
});

describe('Superseded (§14.58 command half, OV4-15)', () => {
  it('is refused without supersededBy, and saved with it', () => {
    const h = harness();
    h.decision();
    h.decision({ rootTs: '1764490500.000100', evidence: [{ ts: '1764490500.000100', role: 'proposal', digest: D(9) }] }, { '1764490500.000100': D(9) });
    ok(setStatus(h, 'alex', 'confirmed'));
    expect(failure(setStatus(h, 'alex', 'superseded')).code).toBe('VALIDATION');
    ok(setStatus(h, 'alex', 'superseded', { supersededBy: 'DEC-2' }));
    expect(dec(h)).toMatchObject({ human_status: 'superseded', superseded_by: 'DEC-2' });
  });

  it('supersededBy must name another existing decision', () => {
    const h = harness();
    h.decision();
    ok(setStatus(h, 'alex', 'confirmed'));
    expect(failure(setStatus(h, 'alex', 'superseded', { supersededBy: 'DEC-1' })).code).toBe('VALIDATION');
    expect(failure(setStatus(h, 'alex', 'superseded', { supersededBy: 'DEC-9' })).code).toBe('VALIDATION');
  });

  it('a transition SM-1 forbids is refused (Not a decision → Confirmed without a newer reading)', () => {
    const h = harness();
    h.decision();
    ok(setStatus(h, 'alex', 'not_a_decision'));
    expect(failure(setStatus(h, 'alex', 'confirmed')).code).toBe('VALIDATION');
  });
});

describe('OV6-9: a materially newer reading is a Candidate', () => {
  it('Set status on B offers Confirmed, Unresolved and Not a decision; saving binds B and A keeps its status in history', () => {
    const h = harness();
    const first = h.decision();
    ok(setStatus(h, 'alex', 'not_a_decision'));
    expect(offered(h)).toBeNull();
    h.observeThread({ [ROOT]: D(1), [REPLY]: D(2), [REPLY2]: D(3) });
    ok(h.submit({ decisionReadings: [h.reading({ summary: 'A real decision after all' })] }));
    expect(offered(h)).toEqual(['confirmed', 'unresolved', 'not_a_decision']);
    ok(setStatus(h, 'priya', 'confirmed'));
    const d = dec(h);
    expect(d.human_version_id).toBe(d.current_version_id);
    expect(d.human_version_id).not.toBe(first.current_version_id);
  });
});

describe('re-confirm and reaffirm (V3, UD-28)', () => {
  it('after an edited cited message, re-confirming saves a non-material person version with the shown digests and clears the flag', () => {
    const h = harness();
    const first = h.decision();
    ok(setStatus(h, 'alex', 'confirmed'));
    h.observeThread({ [ROOT]: D(1), [REPLY]: D(22) });
    expect(h.queries.getDecisionDetail('alex', 'DEC-1', h.clock.now())!.status.flags).toEqual(['changed_since_analysis']);
    expect(offered(h)).toEqual(['confirmed', 'superseded']);
    ok(setStatus(h, 'priya', 'confirmed'));
    const d = dec(h);
    const v = h.row<{ created_by: string; created_by_persona: string; material_change_from: number | null; evidence_json: string; source_observation_id: number }>(
      'SELECT * FROM decision_version WHERE id = ?',
      d.human_version_id,
    );
    expect(d.human_version_id).not.toBe(first.current_version_id);
    expect(v).toMatchObject({ created_by: 'person_reaffirm', created_by_persona: 'priya', material_change_from: null, source_observation_id: obsId(h) });
    expect(JSON.parse(v.evidence_json)).toEqual([
      { ts: ROOT, role: 'proposal', digest: D(1) },
      { ts: REPLY, role: 'agreement', digest: D(22) },
    ]);
    expect(h.queries.getDecisionDetail('alex', 'DEC-1', h.clock.now())!.status.flags).toEqual([]);
  });

  it.each(['unresolved', 'not_a_decision'] as const)('reaffirming %s clears "Changed since analysis" the same way', (status) => {
    const h = harness();
    h.decision();
    ok(setStatus(h, 'alex', status));
    h.observeThread({ [ROOT]: D(1), [REPLY]: D(22) });
    expect(offered(h)).toContain(status);
    ok(setStatus(h, 'alex', status));
    expect(h.queries.getDecisionDetail('alex', 'DEC-1', h.clock.now())!.status.flags).toEqual([]);
    expect(dec(h).human_status).toBe(status);
  });

  it('reaffirming Superseded keeps its DEC-y and must echo it', () => {
    const h = harness();
    h.decision();
    h.decision({ rootTs: '1764490500.000100', evidence: [{ ts: '1764490500.000100', role: 'proposal', digest: D(9) }] }, { '1764490500.000100': D(9) });
    h.decision({ rootTs: '1764490600.000100', evidence: [{ ts: '1764490600.000100', role: 'proposal', digest: D(8) }] }, { '1764490600.000100': D(8) });
    ok(setStatus(h, 'alex', 'confirmed'));
    ok(setStatus(h, 'alex', 'superseded', { supersededBy: 'DEC-2' }));
    h.observeThread({ [ROOT]: D(1), [REPLY]: D(22) });
    expect(h.queries.getDecisionDetail('alex', 'DEC-1', h.clock.now())!.setStatus?.supersededBy).toBe('DEC-2');
    expect(failure(setStatus(h, 'alex', 'superseded', { supersededBy: 'DEC-3' })).code).toBe('VALIDATION');
    ok(setStatus(h, 'alex', 'superseded', { supersededBy: 'DEC-2' }));
    expect(dec(h)).toMatchObject({ human_status: 'superseded', superseded_by: 'DEC-2' });
    expect(h.queries.getDecisionDetail('alex', 'DEC-1', h.clock.now())!.status.flags).toEqual([]);
  });

  it('a reaffirm against a stale observation gets CHANGED and the flag stays', () => {
    const h = harness();
    h.decision();
    ok(setStatus(h, 'alex', 'unresolved'));
    h.observeThread({ [ROOT]: D(1), [REPLY]: D(22) });
    const shown = obsId(h);
    h.observeThread({ [ROOT]: D(1), [REPLY]: D(23) });
    expect(failure(setStatus(h, 'alex', 'unresolved', { observationId: shown })).code).toBe('CHANGED');
    expect(h.queries.getDecisionDetail('alex', 'DEC-1', h.clock.now())!.status.flags).toEqual(['changed_since_analysis']);
  });

  it('a non-material re-confirm keeps a link decided on the earlier version current (OV-5)', () => {
    const h = harness();
    h.decision();
    ok(setStatus(h, 'alex', 'confirmed'));
    h.observePr(7, 'pr7');
    ok(h.submit({ linkJudgments: [{ channelId: CH, rootTs: ROOT, prNumber: 7, prHeadSha: 'a'.repeat(40), outcome: { kind: 'scored', confidence: 'high', signals: ['explicit_reference'], rationale: 'r' } }] }));
    const link = h.row<{ id: number; version: number; decision_version_id: number }>('SELECT * FROM pr_link');
    ok(h.human.reviewLink(h.ctx('alex'), { linkId: link.id, action: 'confirm', decisionVersionId: link.decision_version_id, threadObservationId: obsId(h), prObservationId: h.row<{ id: number }>("SELECT id FROM source_observation WHERE subject_kind = 'pr'").id, expectedVersion: link.version }));
    h.observeThread({ [ROOT]: D(1), [REPLY]: D(22) });
    ok(setStatus(h, 'alex', 'confirmed'));
    const item = h.queries.listLinks('alex', h.clock.now())[0]!;
    expect(item.flags).not.toContain('decision_changed');
    expect(item.state).toBe('confirmed');
  });

  it('materiality is decided by rules/materiality: a whitespace-only summary change never makes a version', () => {
    const h = harness();
    h.decision();
    h.observeThread({ [ROOT]: D(1), [REPLY]: D(2), [REPLY2]: D(3) });
    ok(h.submit({ decisionReadings: [h.reading({ summary: '  Adopt   the new field ' })] }));
    expect(h.count('decision_version')).toBe(1);
  });
});

describe('the decision DTOs', () => {
  it('list items and the detail validate, with allowedActions, evidenceState and epoch', () => {
    const h = harness();
    h.decision();
    h.authors.set(`${CH}:${ROOT}`, { [ROOT]: 'UFX0ALEX01', [REPLY]: 'UFX0PRIYA1' });
    const list = h.queries.listDecisions('alex', h.clock.now());
    expect(list).toHaveLength(1);
    const item = decisionListItemSchema.parse(list[0]);
    expect(item).toMatchObject({ id: 'DEC-1', title: 'Adopt the new field', rootTs: ROOT, evidenceState: 'available', epoch: 0 });
    expect(item.status.sm).toBe('candidate');
    const detail = decisionDetailSchema.parse(h.queries.getDecisionDetail('alex', 'DEC-1', h.clock.now()));
    expect(detail.thread.viewerInThread).toBe(true);
    expect(detail.thread.messages.map((m) => m.ts)).toEqual([ROOT, REPLY]);
    expect(detail.setStatus).toMatchObject({ versionId: dec(h).current_version_id, observationId: obsId(h) });
    expect(h.queries.getDecisionDetail('alex', 'DEC-404', h.clock.now())).toBeNull();
  });

  it('a cited reply missing from a successful read is shown deleted and "Changed since analysis" (X9)', () => {
    const h = harness();
    h.decision();
    ok(setStatus(h, 'alex', 'confirmed'));
    h.observeThread({ [ROOT]: D(1) });
    const detail = h.queries.getDecisionDetail('alex', 'DEC-1', h.clock.now())!;
    expect(detail.thread.messages.find((m) => m.ts === REPLY)).toMatchObject({ deleted: true });
    expect(detail.status.flags).toEqual(['changed_since_analysis']);
  });
});
