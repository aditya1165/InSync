// End-to-end command checks with WP2's real rules/ functions (availability, isMaterialChange,
// decisionFlags, linkFlags). No test in test/commands mocks rules/ any more; these four pin the
// behaviours that used to depend on test doubles.
import { describe, expect, it } from 'vitest';
import { CH, D, failure, harness, ok, REPLY, REPLY2, ROOT, SHA1, SHA2 } from './harness.ts';

type H = ReturnType<typeof harness>;
const threadObs = (h: H) => h.row<{ id: number }>("SELECT id FROM source_observation WHERE subject_kind = 'slack_thread' ORDER BY observation_no DESC").id;
const prObs = (h: H) => h.row<{ id: number }>("SELECT id FROM source_observation WHERE subject_kind = 'pr' ORDER BY observation_no DESC").id;
const dec = (h: H) => h.row<{ current_version_id: number; version: number }>('SELECT * FROM decision');
const setStatus = (h: H, status: 'confirmed' | 'unresolved' | 'not_a_decision' | 'superseded', supersededBy: string | null = null, observationId = threadObs(h)) =>
  h.human.setDecisionStatus(h.ctx('alex'), { decisionId: 'DEC-1', versionId: dec(h).current_version_id, observationId, status, supersededBy, expectedVersion: dec(h).version });
const flags = (h: H) => h.queries.getDecisionDetail('alex', 'DEC-1', h.clock.now())!.status.flags;

describe('commands with the real rules/ functions', () => {
  it('Confirm, Reject and Set status refuse after a failed fetch and past the TTL, and a deleted subject no longer blocks (W2, OV4-14, X9)', () => {
    const h = harness({ limits: (l) => ({ ...l, evidence: { ttlMinutes: 15 } }) });
    h.decision();
    h.observePr(7, 'pr7');
    ok(h.submit({ linkJudgments: [{ channelId: CH, rootTs: ROOT, prNumber: 7, prHeadSha: SHA1, decisionVersionId: dec(h).current_version_id, threadObservationNo: 1, prObservationNo: 1, outcome: { kind: 'scored', confidence: 'high', signals: ['explicit_reference'], rationale: 'r', agreement: 'implements', signalsDisagree: false } }] }));
    const link = h.row<{ id: number; version: number; decision_version_id: number }>('SELECT * FROM pr_link');
    const review = () => h.human.reviewLink(h.ctx('alex'), { linkId: link.id, action: 'reject', decisionVersionId: link.decision_version_id, threadObservationId: threadObs(h), prObservationId: prObs(h), expectedVersion: link.version });
    h.clock.advance(1);
    ok(h.pipeline.installObservation({ subject: { kind: 'pr', id: '7' }, epoch: h.epoch(), outcome: { kind: 'failed', code: 'timeout' } }));
    expect(failure(review()).code).toBe('EVIDENCE_UNAVAILABLE');
    h.clock.advance(20);
    expect(failure(setStatus(h, 'confirmed')).code).toBe('EVIDENCE_UNAVAILABLE');
    ok(h.pipeline.installObservation({ subject: { kind: 'slack_thread', id: `${CH}:${ROOT}` }, epoch: h.epoch(), outcome: { kind: 'deleted', code: 'thread_not_found' } }));
    ok(setStatus(h, 'confirmed'));
  });

  it('a typo-only re-read keeps one version and shows "Changed since analysis"; a contradicting reply creates a pending version (R2-1, V3)', () => {
    const h = harness();
    h.decision();
    ok(setStatus(h, 'confirmed'));
    h.observeThread({ [ROOT]: D(1), [REPLY]: D(22) });
    ok(h.submit({ decisionReadings: [h.reading({ evidence: [{ ts: ROOT, role: 'proposal', digest: D(1) }, { ts: REPLY, role: 'agreement', digest: D(22) }] })] }));
    expect(h.count('decision_version')).toBe(1);
    expect(flags(h)).toEqual(['changed_since_analysis']);
    h.observeThread({ [ROOT]: D(1), [REPLY]: D(22), [REPLY2]: D(3) });
    ok(h.submit({ decisionReadings: [h.reading({ aiStatus: 'unresolved', evidence: [{ ts: REPLY2, role: 'change', digest: D(3) }] })] }));
    expect(h.count('decision_version')).toBe(2);
    expect(flags(h)).toEqual(['changed_since_confirmed']);
  });

  it.each(['unresolved', 'not_a_decision', 'superseded'] as const)('reaffirming %s clears "Changed since analysis"; undo brings it back (UD-28, K-6)', (status) => {
    const h = harness();
    h.decision();
    h.decision({ rootTs: '1764490500.000100', evidence: [{ ts: '1764490500.000100', role: 'proposal', digest: D(9) }] }, { '1764490500.000100': D(9) });
    if (status === 'superseded') ok(setStatus(h, 'confirmed', null, h.row<{ id: number }>("SELECT id FROM source_observation WHERE subject_id = ?", `${CH}:${ROOT}`).id));
    const by = status === 'superseded' ? 'DEC-2' : null;
    const obs = () => h.row<{ id: number }>('SELECT id FROM source_observation WHERE subject_id = ? ORDER BY observation_no DESC', `${CH}:${ROOT}`).id;
    ok(setStatus(h, status, by, obs()));
    h.observeThread({ [ROOT]: D(1), [REPLY]: D(22) });
    expect(flags(h)).toEqual(['changed_since_analysis']);
    ok(setStatus(h, status, by, obs()));
    expect(flags(h)).toEqual([]);
    ok(h.human.undo(h.ctx('alex'), { entityType: 'decision', entityId: 'DEC-1', expectedVersion: dec(h).version }));
    expect(flags(h)).toEqual(['changed_since_analysis']);
  });

  it('a rejected link resurfaces only once the new head is judged a match; a material version flags a decided link (X2, OV6-5, V5)', () => {
    const h = harness();
    h.decision();
    h.observePr(7, 'pr7-1');
    const judge = (head: string, prNo: number) => ({
      channelId: CH,
      rootTs: ROOT,
      prNumber: 7,
      prHeadSha: head,
      decisionVersionId: dec(h).current_version_id,
      threadObservationNo: h.currentNo('slack_thread', `${CH}:${ROOT}`)!,
      prObservationNo: prNo,
      outcome: { kind: 'scored' as const, confidence: 'high' as const, signals: ['explicit_reference' as const], rationale: 'r', agreement: 'implements' as const, signalsDisagree: false },
    });
    ok(h.submit({ linkJudgments: [judge(SHA1, 1)] }));
    const link = () => h.row<{ id: number; version: number; decision_version_id: number }>('SELECT * FROM pr_link');
    ok(h.human.reviewLink(h.ctx('alex'), { linkId: link().id, action: 'reject', decisionVersionId: link().decision_version_id, threadObservationId: threadObs(h), prObservationId: prObs(h), expectedVersion: link().version }));
    h.clock.advance(1);
    h.observePr(7, 'pr7-2');
    expect(h.queries.listLinks('alex', h.clock.now())[0]!.flags).toEqual([]);
    ok(h.submit({ linkJudgments: [judge(SHA2, 2)] }));
    expect(h.queries.listLinks('alex', h.clock.now())[0]!.flags).toEqual(['pr_changed_since_rejected']);
    h.observeThread({ [ROOT]: D(1), [REPLY]: D(2), [REPLY2]: D(3) });
    ok(h.submit({ decisionReadings: [h.reading({ summary: 'A different proposition' })] }));
    expect(h.queries.listLinks('alex', h.clock.now())[0]!.flags).toContain('decision_changed');
  });
});
