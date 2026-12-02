// Links (SM-2; plan §11 tests first "Links"): stale decisionVersionId, threadObservationId or
// prObservationId → CHANGED (command halves of §14.52, §14.70, §14.83); a material version flags and
// re-queues a decided link (V5); an AI judgment on a decided row goes only into ai_* (W-3); not_suggested
// rows stay out of the queue and counts (K3); X2 resurfacing and OV6-5; UD-29.
import { describe, expect, it } from 'vitest';
import { linkItemSchema } from '#shared/dto/links.ts';
import { CH, D, failure, harness, ok, REPLY, REPLY2, ROOT, SHA1, SHA2, type LooseJudgment } from './harness.ts';



type H = ReturnType<typeof harness>;
const scored = (head = SHA1, pr = 7): LooseJudgment => ({ channelId: CH, rootTs: ROOT, prNumber: pr, prHeadSha: head, outcome: { kind: 'scored', confidence: 'high', signals: ['explicit_reference'], rationale: 'It references the decision.' } });
const none = (agreement: 'unrelated' | 'related' | 'unclear', head = SHA1, pr = 7): LooseJudgment => ({ channelId: CH, rootTs: ROOT, prNumber: pr, prHeadSha: head, outcome: { kind: 'no_suggestion', agreement } });
const link = (h: H) =>
  h.row<{ id: number; state: string; version: number; decision_version_id: number; ai_decision_version_id: number | null; ai_confidence: string | null; ai_judged_head_sha: string | null; judged_at: string | null; rejected_at_head_sha: string | null; confidence: string | null }>(
    'SELECT * FROM pr_link',
  );
const obs = (h: H, kind: string, id: string) => h.row<{ id: number }>('SELECT id FROM source_observation WHERE subject_kind = ? AND subject_id = ? ORDER BY observation_no DESC LIMIT 1', kind, id).id;

function suggested(h: H) {
  h.decision();
  h.observePr(7, 'pr7-1');
  ok(h.submit({ linkJudgments: [scored()] }));
  return link(h);
}

function review(h: H, persona: string, action: 'confirm' | 'reject', over: Partial<{ decisionVersionId: number; threadObservationId: number; prObservationId: number; expectedVersion: number }> = {}) {
  const l = link(h);
  const d = h.row<{ current_version_id: number }>('SELECT current_version_id FROM decision');
  return h.human.reviewLink(h.ctx(persona), {
    linkId: l.id,
    action,
    decisionVersionId: over.decisionVersionId ?? d.current_version_id,
    threadObservationId: over.threadObservationId ?? obs(h, 'slack_thread', `${CH}:${ROOT}`),
    prObservationId: over.prObservationId ?? obs(h, 'pr', '7'),
    expectedVersion: over.expectedVersion ?? l.version,
  });
}

const materialB = (h: H) => {
  h.observeThread({ [ROOT]: D(1), [REPLY]: D(2), [REPLY2]: D(3) });
  ok(h.submit({ decisionReadings: [h.reading({ summary: 'A different proposition', evidence: [{ ts: REPLY2, role: 'change', digest: D(3) }] })] }));
};

const queueLinks = (h: H, persona: string, tab: 'needs_review' | 'resolved' = 'needs_review') => h.queries.getReviewQueue(persona, { tab, type: 'link' }, h.clock.now());

describe('judgments create and update links', () => {
  it('a scoring judgment creates a Suggested link judged on the current version', () => {
    const h = harness();
    const l = suggested(h);
    expect(l).toMatchObject({ state: 'suggested', confidence: 'high', decision_version_id: h.row<{ current_version_id: number }>('SELECT current_version_id FROM decision').current_version_id });
    expect(l.judged_at).toBe(h.clock.now());
  });

  it('a no-suggestion judgment stores a hidden not_suggested row that never appears in the queue, lists or counts (K3)', () => {
    const h = harness();
    h.decision();
    h.observePr(7, 'pr7-1');
    ok(h.submit({ linkJudgments: [none('unrelated')] }));
    expect(link(h).state).toBe('not_suggested');
    expect(h.queries.listLinks('alex', h.clock.now())).toEqual([]);
    expect(queueLinks(h, 'alex').counts.needs_review.link).toBe(0);
    expect(queueLinks(h, 'alex').counts.resolved.link).toBe(0);
    expect(h.queries.getDecisionDetail('alex', 'DEC-1', h.clock.now())!.links).toEqual([]);
  });

  it('a later scoring judgment brings a not_suggested row back as Suggested (K3)', () => {
    const h = harness();
    h.decision();
    h.observePr(7, 'pr7-1');
    ok(h.submit({ linkJudgments: [none('related')] }));
    ok(h.submit({ linkJudgments: [scored()] }));
    expect(link(h).state).toBe('suggested');
  });
});

describe('UD-29', () => {
  it('a Suggested link re-judged unrelated leaves the queue and its row is kept as not_suggested', () => {
    const h = harness();
    suggested(h);
    ok(h.submit({ linkJudgments: [none('unrelated')] }));
    expect(link(h).state).toBe('not_suggested');
    expect(queueLinks(h, 'alex').counts.needs_review.link).toBe(0);
  });

  it.each(['related', 'unclear'] as const)('a %s no-suggestion leaves a Suggested link Suggested', (agreement) => {
    const h = harness();
    suggested(h);
    ok(h.submit({ linkJudgments: [none(agreement)] }));
    expect(link(h).state).toBe('suggested');
  });

  it('a confirmed or rejected link judged unrelated keeps its state; the outcome goes to ai_* only (W-3)', () => {
    const h = harness();
    suggested(h);
    ok(review(h, 'alex', 'confirm'));
    const before = link(h);
    h.clock.advance(1);
    ok(h.submit({ linkJudgments: [none('unrelated', SHA2)] }));
    const after = link(h);
    expect(after).toMatchObject({ state: 'confirmed', confidence: before.confidence, decision_version_id: before.decision_version_id, ai_confidence: null, ai_judged_head_sha: SHA2 });
    expect(after.ai_decision_version_id).toBe(before.decision_version_id);
    expect(after.judged_at).toBe(h.clock.now());
  });
});

describe('review bindings (OV4-1, OV5-7, OV6-3)', () => {
  it('confirm binds the decision version shown and attributes it', () => {
    const h = harness();
    suggested(h);
    ok(review(h, 'priya', 'confirm'));
    expect(h.row('SELECT state, decided_by FROM pr_link')).toEqual({ state: 'confirmed', decided_by: 'priya' });
    expect(linkItemSchema.parse(h.queries.listLinks('alex', h.clock.now())[0]).decided?.by.personaId).toBe('priya');
  });

  it('a stale decisionVersionId → CHANGED, nothing bound (§14.52)', () => {
    const h = harness();
    const l = suggested(h);
    materialB(h);
    const r = failure(review(h, 'alex', 'confirm', { decisionVersionId: l.decision_version_id }));
    expect(r.code).toBe('CHANGED');
    expect(link(h).state).toBe('suggested');
  });

  it('a stale threadObservationId → CHANGED (§14.83)', () => {
    const h = harness();
    suggested(h);
    const shown = obs(h, 'slack_thread', `${CH}:${ROOT}`);
    h.observeThread({ [ROOT]: D(1), [REPLY]: D(22) });
    expect(failure(review(h, 'alex', 'confirm', { threadObservationId: shown })).code).toBe('CHANGED');
    expect(link(h).state).toBe('suggested');
  });

  it('a stale prObservationId → CHANGED (§14.70)', () => {
    const h = harness();
    suggested(h);
    const shown = obs(h, 'pr', '7');
    h.observePr(7, 'pr7-2');
    expect(failure(review(h, 'alex', 'reject', { prObservationId: shown })).code).toBe('CHANGED');
    expect(link(h).state).toBe('suggested');
  });

  it('Reject records rejected_at_head_sha', () => {
    const h = harness();
    suggested(h);
    ok(review(h, 'alex', 'reject'));
    expect(link(h)).toMatchObject({ state: 'rejected', rejected_at_head_sha: SHA1 });
  });
});

describe('material versions re-queue decided links (V5, OV4-1)', () => {
  it('a materially different version flags a confirmed link and re-queues it; Confirm rebinds the version shown', () => {
    const h = harness();
    suggested(h);
    ok(review(h, 'alex', 'confirm'));
    expect(queueLinks(h, 'priya', 'resolved').counts.resolved.link).toBe(1);
    materialB(h);
    const item = h.queries.listLinks('priya', h.clock.now())[0]!;
    expect(item.flags).toContain('decision_changed');
    expect(item.allowedActions.filter((a) => a.enabled).map((a) => a.action)).toEqual(expect.arrayContaining(['confirm_link', 'reject_link']));
    expect(queueLinks(h, 'priya').counts.needs_review.link).toBe(1);
    ok(review(h, 'priya', 'confirm'));
    expect(link(h).decision_version_id).toBe(h.row<{ current_version_id: number }>('SELECT current_version_id FROM decision').current_version_id);
    expect(queueLinks(h, 'priya').counts.needs_review.link).toBe(0);
  });

  it('a rejected link re-queues with a material version and the rejection stays in history', () => {
    const h = harness();
    suggested(h);
    ok(review(h, 'alex', 'reject'));
    materialB(h);
    expect(link(h).state).toBe('rejected');
    expect(queueLinks(h, 'alex').counts.needs_review.link).toBe(1);
    expect(h.count('audit_event', "entity_type = 'pr_link' AND action = 'reject'")).toBe(1);
  });
});

describe('X2 and OV6-5: a reworked PR resurfaces a rejection, still Rejected', () => {
  it('a new head that the AI now matches resurfaces the link; a new Reject updates rejected_at_head_sha', () => {
    const h = harness();
    suggested(h);
    ok(review(h, 'alex', 'reject'));
    h.clock.advance(1);
    h.observePr(7, 'pr7-2');
    ok(h.submit({ linkJudgments: [scored(SHA2)] }));
    expect(link(h).state).toBe('rejected');
    const item = h.queries.listLinks('alex', h.clock.now())[0]!;
    expect(item.flags).toContain('pr_changed_since_rejected');
    expect(queueLinks(h, 'alex').counts.needs_review.link).toBe(1);
    ok(review(h, 'alex', 'reject'));
    expect(link(h).rejected_at_head_sha).toBe(SHA2);
    expect(queueLinks(h, 'alex').counts.needs_review.link).toBe(0);
  });

  it('an evidence-only refresh after a push does not resurface it until the new head is judged (OV6-5)', () => {
    const h = harness();
    suggested(h);
    ok(h.submit({ linkJudgments: [scored()] }));
    ok(review(h, 'alex', 'reject'));
    h.clock.advance(1);
    h.observePr(7, 'pr7-2');
    expect(h.queries.listLinks('alex', h.clock.now())[0]!.flags).not.toContain('pr_changed_since_rejected');
    expect(queueLinks(h, 'alex').counts.needs_review.link).toBe(0);
  });
});

describe('the link DTO', () => {
  it('validates, carries the binding the review echoes, and the headline for an unconfirmed decision', () => {
    const h = harness();
    suggested(h);
    const item = linkItemSchema.parse(h.queries.listLinks('alex', h.clock.now())[0]);
    expect(item.binding).toEqual({
      decisionVersionId: h.row<{ current_version_id: number }>('SELECT current_version_id FROM decision').current_version_id,
      threadObservationId: obs(h, 'slack_thread', `${CH}:${ROOT}`),
      prObservationId: obs(h, 'pr', '7'),
    });
    expect(item.headline.map((l) => l.key)).toEqual(['uncertainty.possible_match', 'uncertainty.not_confirmed_connection']);
    expect(item.pr.headSha).toBe(SHA1);
  });

  it('a user-created link (Should) is Confirmed, origin user', () => {
    const h = harness();
    h.decision();
    const created = ok(h.human.createLink(h.ctx('alex'), { decisionId: 'DEC-1', prNumber: 9 }));
    expect(h.row('SELECT state, origin, decided_by FROM pr_link WHERE id = ?', created.linkId)).toEqual({ state: 'confirmed', origin: 'user', decided_by: 'alex' });
    expect(failure(h.human.createLink(h.ctx('alex'), { decisionId: 'DEC-1', prNumber: 9 })).code).toBe('CONFLICT');
  });
});
