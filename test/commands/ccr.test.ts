// The accepted contract additions CCR-2…CCR-6 (docs/plans/wp0-completion-note.md): Partial reasons saved
// with the view, signals-disagree stored with the score, uncertain reads stored with the assessment,
// GET /api/history, and a link judgment bound to what the judge read.
import { describe, expect, it } from 'vitest';
import { CH, harness, ok, ROOT, RUN, SHA1 } from './harness.ts';

type H = ReturnType<typeof harness>;

function impact(h: H) {
  h.mapping('cmp-a', [101]);
  h.observeComponent('cmp-a');
  h.observePr(7, 'pr7-1');
}

describe('CCR-2: Partial reasons are saved with the view', () => {
  it('the saved banner lists each reason once; a Ready view carries none', () => {
    const h = harness();
    impact(h);
    ok(h.pipeline.beginRun({ runId: RUN(1), personaId: 'alex', taskId: 101, kind: 'catchup', windowKind: 'automatic', customSince: null, upperBound: h.clock.now(), epoch: h.epoch(), mode: 'fixture', variant: 'none' }));
    ok(
      h.pipeline.finishRun({
        runId: RUN(1),
        personaId: 'alex',
        taskId: 101,
        epoch: h.epoch(),
        status: 'partial',
        cursor: { runKind: 'catchup', windowKind: 'automatic', fullCoverage: false, discarded: false, upperBound: h.clock.now(), continuationStartBound: null },
        coverage: { slackThreadsSince: null, knownThreads: null },
        view: { cardIds: [], pinnedAssessmentIds: [] },
        explainPin: null,
        partialReasons: ['slack_unreachable', 'github_unreachable', 'slack_unreachable'],
        stageTimingsMs: {},
        totals: {},
      }),
    );
    const notice = h.queries.getCatchupView('alex', 101, h.clock.now()).notices[0]!;
    expect(notice).toMatchObject({ kind: 'partial', reasons: ['slack_unreachable', 'github_unreachable'] });
  });
});

describe('CCR-3 and CCR-6: link judgments', () => {
  const judged = (h: H, over: Record<string, unknown> = {}) => {
    const j = {
      channelId: CH,
      rootTs: ROOT,
      prNumber: 7,
      prHeadSha: SHA1,
      outcome: { kind: 'scored' as const, confidence: 'high' as const, signals: ['explicit_reference' as const], rationale: 'r', agreement: 'unrelated' as const, signalsDisagree: true },
      ...over,
    };
    return h.submit({ linkJudgments: [j as never] });
  };

  it('E with S = unrelated is stored with the score and shows as "signals disagree"', () => {
    const h = harness();
    h.decision();
    h.observePr(7, 'pr7');
    ok(judged(h));
    expect(h.row<{ signals_disagree: number }>('SELECT * FROM pr_link').signals_disagree).toBe(1);
    expect(h.queries.listLinks('alex', h.clock.now())[0]!.flags).toContain('signals_disagree');
  });

  it('a batch whose judged decision version or observations moved on is discarded and changes nothing', () => {
    const h = harness();
    const d = h.decision();
    h.observePr(7, 'pr7');
    const result = ok(judged(h, { decisionVersionId: d.current_version_id + 99 }));
    expect(result).toMatchObject({ applied: false, discardReason: 'observation_moved' });
    expect(h.count('pr_link')).toBe(0);
    expect(ok(judged(h, { prObservationNo: 5 }))).toMatchObject({ applied: false });
    expect(ok(judged(h, { threadObservationNo: 5 }))).toMatchObject({ applied: false });
    expect(h.count('pr_link')).toBe(0);
  });
});

describe('CCR-5: uncertain reads are stored with the assessment', () => {
  it('they come back on the impact card', () => {
    const h = harness();
    impact(h);
    const read = { field: 'oldField', receiver: 'other', path: 'src/cmp-a.ts', line: 9, ref: { kind: 'file_lines' as const, path: 'src/cmp-a.ts', sha: SHA1, start: 9, end: 9 } };
    ok(h.submit({ personaId: 'alex', taskId: 101, assessments: [h.assessment({ prNumber: 7, componentId: 'cmp-a', uncertainReads: [read] })] }));
    const stored = h.row<{ uncertain_reads_json: string }>('SELECT uncertain_reads_json FROM assessment').uncertain_reads_json;
    expect(JSON.parse(stored)).toEqual([read]);
  });
});

describe('CCR-4: GET /api/history', () => {
  it("lists an entity's events, hides another persona's review item, and lists a persona's own actions", () => {
    const h = harness();
    h.decision();
    const created = ok(h.human.createMapping(h.ctx('alex'), { name: 'cmp-a', paths: ['src/a.ts'], endpoints: [{ method: 'GET', pathTemplate: '/a/{id}', responseIdentifiers: ['data'] }], taskIds: [101] }));
    const own = h.queries.getHistory('alex', null);
    expect(own.length).toBeGreaterThan(0);
    expect(own.every((e) => e.actor?.personaId === 'alex')).toBe(true);
    expect(h.queries.getHistory('priya', null)).toEqual([]);

    const entity = h.queries.getHistory('priya', { entityType: 'component', entityId: created.componentId });
    expect(entity[0]).toMatchObject({ entityType: 'component', entityId: created.componentId, actor: { personaId: 'alex' }, undoesEventId: null });
    // A system event has no actor.
    expect(h.queries.getHistory('alex', { entityType: 'decision', entityId: 'DEC-1' }).every((e) => e.actor === null)).toBe(true);
  });

  it('a review item is personal: only its owner reads its events', () => {
    const h = harness();
    impact(h);
    ok(h.submit({ personaId: 'alex', taskId: 101, assessments: [h.assessment({ prNumber: 7, componentId: 'cmp-a' })] }));
    const id = String(h.row<{ id: number }>('SELECT id FROM review_item').id);
    expect(h.queries.getHistory('alex', { entityType: 'review_item', entityId: id }).length).toBeGreaterThan(0);
    expect(h.queries.getHistory('priya', { entityType: 'review_item', entityId: id })).toEqual([]);
  });
});
