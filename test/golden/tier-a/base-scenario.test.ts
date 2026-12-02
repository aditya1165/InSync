import { afterEach, expect, it } from 'vitest';
import { fixtureTs } from '#shared/fixtures/time.ts';
import type { Variant } from '#shared/enums.ts';
import { updatesResponseSchema } from '#shared/dto/updates.ts';
import { prByKey, threadByKey } from '../../../scripts/fixture-tools.ts';
import { Browser } from '../../api/harness.ts';
import { createGoldenHarness, DEFAULT_RESET_AT, type GoldenHarness, type HarnessOptions } from '../harness/index.ts';

const opened: GoldenHarness[] = [];
async function harness(options?: HarnessOptions) {
  const h = await createGoldenHarness(options);
  opened.push(h);
  return h;
}

afterEach(async () => {
  while (opened.length) await opened.pop()!.close();
});

const impacts = (run: Awaited<ReturnType<GoldenHarness['catchup']>>) => run.cards.filter((card) => card.kind === 'impact');
const decisionFor = (h: GoldenHarness, key: string, resetAt = DEFAULT_RESET_AT) => {
  const thread = threadByKey(h.scenario, key);
  const ts = fixtureTs(resetAt, thread.messages[0]!.id);
  return h.queries.listDecisions('alex', resetAt).find((decision) => decision.channel.id === thread.channelId && decision.rootTs === ts);
};

it('S-1 shows a cited, potentially breaking PR-A at high relevance', async () => {
  const h = await harness();
  const run = await h.catchup('alex', 1);
  expect(run.status).toBe('ready');
  const card = impacts(run).find((card) => card.pr.number === prByKey(h.scenario, 'A').number);
  expect(card).toMatchObject({
    relevance: { label: 'high' }, pr: { stateLabel: { key: 'pr_state.may_affect_open' } },
    impact: { classification: 'potentially_breaking', certainty: 'cited', citations: [expect.objectContaining({ field: 'user_name', receiver: 'profile', path: expect.stringContaining('ProfileSettings.tsx') })] },
  });
  expect(h.queries.getCatchupView('alex', 1, h.control.clock.now()).runId).toBe(run.runId);
});

it('S-1 shows Priya’s confirmation and a high-confidence link with explicit reference and corroboration', async () => {
  const h = await harness();
  const run = await h.catchup('alex', 1);
  const card = impacts(run).find((card) => card.pr.number === prByKey(h.scenario, 'A').number);
  expect(card?.discussion).toMatchObject({ kind: 'linked', decision: { id: 'DEC-1', status: { sm: 'confirmed' } }, link: { confidence: 'high' } });
  expect(card?.discussion.kind === 'linked' && card.discussion.link.signals).toEqual(expect.arrayContaining(['explicit_reference', 'endpoint_overlap', 'cited_field_use']));
  expect(card?.impact.nextActions.map((action) => action.action)).toEqual(['check_response_fields', 'run_integration_check']);
  const confirmed = h.queries.getDecisionDetail('alex', 'DEC-1', h.control.clock.now());
  expect(confirmed?.readings.current).toMatchObject({ humanStatus: 'confirmed', attribution: { by: { displayName: 'Priya' } } });
});

it('S-2 stays AI-inferred and unresolved, with a possible match and non-breaking PR-B', async () => {
  const h = await harness();
  const run = await h.catchup('alex', 1);
  const card = impacts(run).find((card) => card.pr.number === prByKey(h.scenario, 'B').number);
  expect(card).toMatchObject({ impact: { classification: 'non_breaking' }, discussion: { kind: 'linked', decision: { status: { aiStatus: 'unresolved' } }, link: { headline: expect.arrayContaining([expect.objectContaining({ key: 'uncertainty.possible_match' })]) } } });
  expect(decisionFor(h, 'T2')?.status.sm).toBe('candidate');
});

it('S-3 exposes retry and dependency uncertainty without reading the restricted channel', async () => {
  const h = await harness();
  // Any attempt to read the restricted thread would be counted before the fixture could answer.
  const t3 = threadByKey(h.scenario, 'T3');
  const before = h.control.counters.count('slack', 'readThread');
  const run = await h.catchup('alex', 2);
  const [card] = impacts(run);
  expect(card).toMatchObject({ pr: { number: prByKey(h.scenario, 'C').number }, evidenceState: 'unavailable', review: { state: 'needs_review' } });
  expect(card?.flags.map((flag) => flag.flag)).toEqual(expect.arrayContaining(['dependency_not_verified', 'evidence_unavailable']));
  expect(card?.allowedActions.map((action) => action.action)).toContain('retry_evidence');
  expect(decisionFor(h, 'T3')).toBeUndefined();
  expect(h.llm.calls().every((call) => !JSON.stringify(call.input).includes(t3.messages[0]!.text))).toBe(true);
  expect(h.control.counters.count('slack', 'readThread') - before).toBe(5);
});

it('S-4 is excluded from catch-up but present in All updates without any LLM call', async () => {
  const h = await harness();
  const one = await h.catchup('alex', 1);
  const two = await h.catchup('alex', 2);
  const noise = ['D', 'E', 'F'].map((key) => prByKey(h.scenario, key).number);
  expect([...impacts(one), ...impacts(two)].map((card) => card.pr.number).filter((number) => noise.includes(number))).toEqual([]);
  const browser = new Browser(h.app);
  await browser.login('alex');
  h.llm.clear();
  const updates = updatesResponseSchema.parse((await browser.get(`/api/updates?since=${encodeURIComponent(one.window.since)}`)).json());
  expect(updates.prs.map((pr) => pr.number)).toEqual(expect.arrayContaining(noise));
  for (const key of ['T4a', 'T4b']) {
    const t = threadByKey(h.scenario, key);
    expect(updates.threads.map((thread) => thread.ref)).toContainEqual({ kind: 'slack_thread', channel: t.channelId, rootTs: fixtureTs(DEFAULT_RESET_AT, t.messages[0]!.id) });
  }
  expect(h.llm.calls()).toEqual([]);
});

it('§14.11 never sends the off-topic T4 threads to a model during catch-up', async () => {
  const h = await harness();
  for (const task of [1, 2, 4]) await h.catchup('alex', task);
  const inputs = JSON.stringify(h.llm.calls().filter((call) => call.task === 'extract_decisions').map((call) => call.input));
  for (const key of ['T4a', 'T4b']) expect(inputs).not.toContain(threadByKey(h.scenario, key).messages[0]!.text);
  expect(h.llm.calls().filter((call) => call.task === 'extract_decisions')).toHaveLength(3);
});

it('§14.5 5a renders an unverified AI agreement and cites Sam', async () => {
  const h = await harness({ variant: '5a' });
  await h.catchup('alex', 1);
  const t2 = decisionFor(h, 'T2')!;
  const detail = h.queries.getDecisionDetail('alex', t2.id, h.control.clock.now());
  expect(t2.status).toMatchObject({ aiStatus: 'likely_agreed', sm: 'candidate' });
  expect(detail?.readings.current.humanStatus).toBeNull();
  expect(detail?.thread.messages).toContainEqual(expect.objectContaining({ author: expect.objectContaining({ displayName: 'Sam' }), role: 'agreement' }));
});

it.each<Variant>(['none', '5b'])('§14.22 %s has the expected T5 links', async (variant) => {
  const h = await harness({ variant });
  for (const task of [1, 2, 4]) await h.catchup('alex', task);
  const links = h.queries.listLinks('alex', h.control.clock.now()).filter((link) => link.decision.id === decisionFor(h, 'T5')?.id);
  expect(links.map((link) => link.pr.number)).toEqual(variant === '5b' ? [prByKey(h.scenario, 'G').number] : []);
});

it('5a and 5b preserve the other S-1–S-4 results after the new OrderHistory task runs', async () => {
  const expected = await scenarioFacts('none');
  expect(await scenarioFacts('5a')).toEqual(expected);
  expect(await scenarioFacts('5b')).toEqual(expected);
});

async function scenarioFacts(variant: Variant, resetAt = DEFAULT_RESET_AT, keepDecision = false) {
  const h = await harness({ variant, resetAt });
  await h.catchup('alex', 4);
  const one = await h.catchup('alex', 1);
  const two = await h.catchup('alex', 2);
  return [one, two].map((run) => impacts(run).map((card) => ({
    number: card.pr.number, relevance: card.relevance, classification: card.impact.classification,
    citations: card.impact.citations, explanation: card.impact.explanation,
    flags: card.flags, evidenceState: card.evidenceState, discussion: card.discussion.kind,
    link: card.discussion.kind === 'linked' ? {
      confidence: card.discussion.link.confidence,
      headline: card.discussion.link.headline,
      ...(keepDecision ? { decision: {
        ...card.discussion.decision,
        status: {
          ...card.discussion.decision.status,
          chips: card.discussion.decision.status.chips.map((chip) => ({
            ...chip,
            params: Object.fromEntries(Object.entries(chip.params).filter(([name]) => name !== 'date')),
          })),
        },
      } } : {}),
    } : null,
  })));
}

it('A-7 keeps the seeded DEC-1 confirmation on version one without stale flags', async () => {
  const h = await harness();
  const before = h.queries.getCurrentDecisionVersions().find((row) => row.decisionId === 'DEC-1');
  await h.catchup('alex', 1);
  expect(decisionFor(h, 'T1')?.status.flags).toEqual([]);
  const after = h.queries.getCurrentDecisionVersions().find((row) => row.decisionId === 'DEC-1');
  expect(after).toMatchObject({ versionNo: 1, id: before?.id });
});

it('E-9 rebases fixture times without changing cards or using different fixture keys', async () => {
  expect(await scenarioFacts('none', '2026-12-30T09:00:00.000Z', true)).toEqual(await scenarioFacts('none', DEFAULT_RESET_AT, true));
});

it('§14.1 scans all allowlisted discussions once and makes no provider calls on a second Scan', async () => {
  const h = await harness();
  expect((await h.scan('alex')).scan).toEqual({ threadsRead: 5, decisionsFound: 3 });
  expect(decisionFor(h, 'T1')?.status.sm).toBe('confirmed');
  expect(decisionFor(h, 'T2')?.status.aiStatus).toBe('unresolved');
  expect(decisionFor(h, 'T4a')).toBeUndefined();
  expect(h.llm.calls().every((call) => call.task === 'extract_decisions')).toBe(true);
  h.llm.clear();
  expect((await h.scan('alex')).status).toBe('ready');
  expect(h.llm.calls()).toEqual([]);
});

it('§14.30 exposes rule facts through queries during a budget refusal with zero provider calls', async () => {
  const h = await harness({ limits: (defaults) => ({ ...defaults, spend: { dailyCapUsd: 0 } }) });
  const run = await h.catchup('alex', 1);
  expect(run.notices).toContainEqual(expect.objectContaining({ kind: 'budget_paused' }));
  expect(impacts(run).map((card) => card.impact.classification)).toEqual(expect.arrayContaining(['non_breaking', 'potentially_breaking']));
  expect(h.queries.getCatchupView('alex', 1, h.control.clock.now()).cards).toEqual(run.cards);
  expect(h.llm.calls()).toEqual([]);
});
