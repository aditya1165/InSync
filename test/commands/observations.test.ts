// installObservation and publication compare-and-swap (plan §11 tests first "Observations" and
// "Publication"; design §9 item 4; R2-3, V1-A, OV-1, OV-7, OV4-3, OV4-11, OV5-5, X7, X9).
import { describe, expect, it } from 'vitest';
import { CH, D, failure, harness, ok, REPLY, ROOT } from './harness.ts';



type H = ReturnType<typeof harness>;
const install = (h: H, fingerprint: string, expected: number | null) =>
  h.pipeline.installObservation({ subject: { kind: 'pr', id: '7' }, epoch: h.epoch(), outcome: { kind: 'observed', fingerprint, expectedObservationNo: expected, prState: 'open', baseRef: 'main', referencedThreads: [] } });
const current = (h: H, kind = 'pr', id = '7') =>
  h.row<{ id: number; observation_no: number; fingerprint: string; last_checked_at: string | null; last_failed_at: string | null; deleted_at: string | null; observed_at: string }>(
    'SELECT * FROM source_observation WHERE subject_kind = ? AND subject_id = ? ORDER BY observation_no DESC LIMIT 1',
    kind,
    id,
  );

describe('installObservation (OV4-11, V1-A, OV4-3)', () => {
  it('the first install becomes observation 1 with last_checked_at set', () => {
    const h = harness();
    const r = ok(install(h, 'fp-1', null));
    expect(r).toMatchObject({ status: 'installed', observationNo: 1 });
    expect(current(h)).toMatchObject({ observation_no: 1, fingerprint: 'fp-1', last_checked_at: h.clock.now() });
  });

  it('a new fingerprint installs the next number when the expected one is still current', () => {
    const h = harness();
    ok(install(h, 'fp-1', null));
    expect(ok(install(h, 'fp-2', 1))).toMatchObject({ status: 'installed', observationNo: 2 });
  });

  it('an identical fingerprint reuses the current observation and sets last_checked_at (V1-A, OV4-3)', () => {
    const h = harness();
    const first = ok(install(h, 'fp-1', null));
    h.clock.advance(3);
    const again = ok(install(h, 'fp-1', 1));
    expect(again).toMatchObject({ status: 'reused', observationId: first.observationId, observationNo: 1 });
    expect(h.count('source_observation')).toBe(1);
    expect(current(h).last_checked_at).toBe(h.clock.now());
  });

  it('an install whose subject moved on during the fetch is refused, and nothing changes (OV4-11)', () => {
    const h = harness();
    ok(install(h, 'fp-1', null));
    ok(install(h, 'fp-2', 1));
    const audits = h.count('audit_event');
    expect(ok(install(h, 'fp-old', 1)).status).toBe('refused');
    expect(current(h)).toMatchObject({ observation_no: 2, fingerprint: 'fp-2' });
    expect(h.count('audit_event')).toBe(audits);
  });

  it('a failed fetch sets only last_failed_at on the current observation (W2)', () => {
    const h = harness();
    ok(install(h, 'fp-1', null));
    const before = current(h);
    h.clock.advance(2);
    expect(ok(h.pipeline.installObservation({ subject: { kind: 'pr', id: '7' }, epoch: h.epoch(), outcome: { kind: 'failed', code: 'timeout' } })).status).toBe('recorded');
    expect(current(h)).toEqual({ ...before, last_failed_at: h.clock.now() });
  });

  it('a pinned-revision read records only its outcome and never installs a fingerprint (OV5-5)', () => {
    const h = harness();
    ok(h.pipeline.installObservation({ subject: { kind: 'component', id: 'cmp-a' }, epoch: h.epoch(), outcome: { kind: 'observed', fingerprint: 'head', expectedObservationNo: null } }));
    h.clock.advance(4);
    ok(h.pipeline.installObservation({ subject: { kind: 'component', id: 'cmp-a' }, epoch: h.epoch(), outcome: { kind: 'pinned_read', ok: true } }));
    expect(current(h, 'component', 'cmp-a')).toMatchObject({ observation_no: 1, fingerprint: 'head', last_checked_at: h.clock.now() });
    h.clock.advance(1);
    ok(h.pipeline.installObservation({ subject: { kind: 'component', id: 'cmp-a' }, epoch: h.epoch(), outcome: { kind: 'pinned_read', ok: false } }));
    expect(current(h, 'component', 'cmp-a')).toMatchObject({ observation_no: 1, last_failed_at: h.clock.now() });
    expect(h.count('source_observation')).toBe(1);
  });

  it('a thread-level "not found" sets deleted_at and counts as read (X7, X9)', () => {
    const h = harness();
    h.observeThread({ [ROOT]: D(1) });
    h.clock.advance(2);
    ok(h.pipeline.installObservation({ subject: { kind: 'slack_thread', id: `${CH}:${ROOT}` }, epoch: h.epoch(), outcome: { kind: 'deleted', code: 'thread_not_found' } }));
    expect(current(h, 'slack_thread', `${CH}:${ROOT}`)).toMatchObject({ observation_no: 1, deleted_at: h.clock.now(), last_checked_at: h.clock.now() });
  });

  it('a deleted decision thread stays resolvable: its decision is Available and Set status works (X9)', () => {
    const h = harness();
    h.decision();
    ok(h.pipeline.installObservation({ subject: { kind: 'slack_thread', id: `${CH}:${ROOT}` }, epoch: h.epoch(), outcome: { kind: 'deleted', code: 'thread_not_found' } }));
    const detail = h.queries.getDecisionDetail('alex', 'DEC-1', h.clock.now())!;
    expect(detail.thread.deleted).toBe(true);
    expect(detail.allowedActions.find((a) => a.action === 'set_status')?.enabled).toBe(true);
  });

  it('deleted is for Slack threads only', () => {
    const h = harness();
    ok(install(h, 'fp-1', null));
    expect(failure(h.pipeline.installObservation({ subject: { kind: 'pr', id: '7' }, epoch: h.epoch(), outcome: { kind: 'deleted', code: 'x' } })).code).toBe('VALIDATION');
  });

  it('records message digests for threads and state, base branch and referenced threads for PRs', () => {
    const h = harness();
    h.observeThread({ [ROOT]: D(1), [REPLY]: D(2) });
    h.observePr(7, 'fp', { prState: 'merged', baseRef: 'release', referencedThreads: [{ channelId: CH, rootTs: ROOT }] });
    expect(h.queries.getCurrentObservation({ kind: 'slack_thread', id: `${CH}:${ROOT}` })?.messageDigests).toEqual({ [ROOT]: D(1), [REPLY]: D(2) });
    expect(h.queries.getCurrentObservation({ kind: 'pr', id: '7' })).toMatchObject({ prState: 'merged', baseRef: 'release', referencedThreads: [{ channelId: CH, rootTs: ROOT }] });
  });
});

describe('submitSuggestions publication compare-and-swap (R2-3, OV-7; command inputs to §14.19, §14.57, §14.79)', () => {
  function prepared(h: H) {
    h.mapping('cmp-a', [101]);
    h.observeComponent('cmp-a');
    h.observePr(7, 'pr7-1');
    h.observeThread({ [ROOT]: D(1), [REPLY]: D(2) });
    const batch = {
      taskId: 101,
      assessments: [h.assessment({ prNumber: 7, componentId: 'cmp-a' })],
      decisionReadings: [h.reading()],
    };
    return { batch, captured: h.captured([{ kind: 'pr', id: '7' }, { kind: 'slack_thread', id: `${CH}:${ROOT}` }], 101) };
  }
  const nothingWritten = (h: H) => {
    expect(h.count('assessment')).toBe(0);
    expect(h.count('review_item')).toBe(0);
    expect(h.count('decision')).toBe(0);
  };

  it('applies a batch whose captured state is still current', () => {
    const h = harness();
    const { batch, captured } = prepared(h);
    expect(ok(h.submit({ ...batch, captured }))).toMatchObject({ applied: true, discardReason: null });
  });

  it('discards a batch analyzed against an observation that moved on (same-timestamp edit, reaction removal, force-push)', () => {
    const h = harness();
    const { batch, captured } = prepared(h);
    h.observeThread({ [ROOT]: D(1), [REPLY]: D(22) });
    expect(ok(h.submit({ ...batch, captured }))).toMatchObject({ applied: false, discardReason: 'observation_moved', assessmentIds: [] });
    nothingWritten(h);
  });

  it('discards a batch analyzed against an older mapping version', () => {
    const h = harness();
    const { batch, captured } = prepared(h);
    const c = h.row<{ version: number }>('SELECT version FROM component');
    ok(h.human.updateMapping(h.ctx('priya'), { componentId: 'cmp-a', expectedVersion: c.version, name: 'cmp-a', paths: ['src/other.ts'], endpoints: [{ method: 'GET', pathTemplate: '/x', responseIdentifiers: ['data'] }], taskIds: [101] }));
    expect(ok(h.submit({ ...batch, captured }))).toMatchObject({ applied: false, discardReason: 'mapping_changed' });
    nothingWritten(h);
  });

  it('verifying a mapping mid-run discards nothing (V1-B)', () => {
    const h = harness();
    const { batch, captured } = prepared(h);
    const c = h.row<{ version: number }>('SELECT version FROM component');
    ok(h.human.verifyMapping(h.ctx('priya'), { componentId: 'cmp-a', action: 'verify', expectedVersion: c.version }));
    expect(ok(h.submit({ ...batch, captured })).applied).toBe(true);
  });

  it('discards a batch analyzed against another component set (task unlink, OV-7, K-7)', () => {
    const h = harness();
    const { batch, captured } = prepared(h);
    h.mapping('cmp-b', [101]);
    expect(ok(h.submit({ ...batch, captured }))).toMatchObject({ applied: false, discardReason: 'component_set_changed' });
    nothingWritten(h);
  });

  it('a batch from before a reset is refused with RESET and writes nothing', () => {
    const h = harness();
    const { batch, captured } = prepared(h);
    const old = h.epoch();
    ok(h.admin.reset({ mode: 'fixture', variant: 'none', studyPersonaId: null }));
    expect(failure(h.submit({ ...batch, captured, epoch: old })).code).toBe('RESET');
    nothingWritten(h);
  });

  it('an identical re-fetch reuses the observation, so a second persona publishes the same card (two personas on one PR)', () => {
    const h = harness();
    const { batch, captured } = prepared(h);
    h.observePr(7, 'pr7-1');
    expect(ok(h.submit({ ...batch, captured })).applied).toBe(true);
    expect(ok(h.submit({ ...batch, captured, personaId: 'priya' })).applied).toBe(true);
    expect(h.count('review_item')).toBe(2);
    expect(h.count('assessment')).toBe(1);
  });

  it('marks a mapping outdated only on positive evidence, without touching mapping_version', () => {
    const h = harness();
    prepared(h);
    ok(h.submit({ taskId: 101, mappingsOutdated: [{ componentId: 'cmp-a', reason: 'path missing at head' }] }));
    expect(h.row('SELECT outdated_reason, mapping_version FROM component')).toEqual({ outdated_reason: 'path missing at head', mapping_version: 1 });
  });

  it('AI writes never touch human state (INV-03): only new versions and current_version_id', () => {
    const h = harness();
    h.decision();
    const d = h.row<{ current_version_id: number; version: number }>('SELECT * FROM decision');
    ok(h.human.setDecisionStatus(h.ctx('alex'), { decisionId: 'DEC-1', versionId: d.current_version_id, observationId: h.row<{ id: number }>('SELECT id FROM source_observation').id, status: 'confirmed', supersededBy: null, expectedVersion: d.version }));
    h.observeThread({ [ROOT]: D(1), [REPLY]: D(2), '1764490900.000100': D(5) });
    ok(h.submit({ decisionReadings: [h.reading({ summary: 'Changed proposition', aiStatus: 'unresolved' })] }));
    expect(h.row('SELECT human_status, human_by, human_version_id FROM decision')).toEqual({ human_status: 'confirmed', human_by: 'alex', human_version_id: d.current_version_id });
  });
});
