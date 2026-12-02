// Golden tests, tier C (plan §13.3): versions, links, reviews and the queue. Each needs WP5's pipeline through the golden harness
// (test/golden/harness), so each is a todo until WP5 tier 5.C turns it green. Row numbers are design §14's
// "Required proof" rows as numbered in plan Appendix A.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { HumanStatus } from '#shared/enums.ts';
import type { DecisionDetail } from '#shared/dto/decisions.ts';
import { encodeEvidenceRef } from '#shared/evidence.ts';
import { fixtureTime, fixtureTs } from '#shared/fixtures/time.ts';
import { Browser } from '../../api/harness.ts';
import { prByKey, threadByKey } from '../../../scripts/fixture-tools.ts';
import { createGoldenHarness, DEFAULT_RESET_AT, type GoldenHarness, type HarnessOptions } from '../harness/index.ts';

const opened: GoldenHarness[] = [];
const tempDirs: string[] = [];
const minute = (offset: number) => fixtureTime(DEFAULT_RESET_AT, offset);
const cards = (run: Awaited<ReturnType<GoldenHarness['catchup']>>) => run.cards.filter((card) => card.kind === 'impact');
const t1Decision = 'DEC-1';

async function harness(options?: HarnessOptions) {
  const h = await createGoldenHarness(options);
  opened.push(h);
  return h;
}

afterEach(async () => {
  while (opened.length) await opened.pop()!.close();
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function profileCard(h: GoldenHarness, run: Awaited<ReturnType<GoldenHarness['catchup']>>) {
  return cards(run).find((card) => card.pr.number === prByKey(h.scenario, 'A').number)!;
}

function resolve(h: GoldenHarness, card: ReturnType<typeof profileCard>) {
  expect(h.human.reviewItemAction(h.ctx('alex'), {
    itemId: card.review.itemId, action: 'confirm', assessmentId: card.impact.assessmentId,
    expectedVersion: card.review.version, remind: null,
  }).ok).toBe(true);
}

function detail(h: GoldenHarness, id = t1Decision) {
  const decision = h.queries.getDecisionDetail('alex', id, h.control.clock.now());
  if (!decision) throw new Error('Decision missing from fixture');
  return decision;
}

function setStatus(h: GoldenHarness, shown: DecisionDetail, status: HumanStatus, supersededBy: string | null = null) {
  if (!shown.setStatus) throw new Error('Set status was not offered');
  return h.human.setDecisionStatus(h.ctx('alex'), {
    decisionId: shown.id, versionId: shown.setStatus.versionId, observationId: shown.setStatus.observationId,
    expectedVersion: shown.version, status, supersededBy,
  });
}

function decisionIdFor(h: GoldenHarness, key: string) {
  const source = threadByKey(h.scenario, key);
  const rootTs = fixtureTs(DEFAULT_RESET_AT, source.messages[0]!.id);
  return h.queries.getCurrentDecisionVersions().find((row) => row.channelId === source.channelId && row.rootTs === rootTs)!.decisionId;
}

async function changeReading(h: GoldenHarness, key: string, offset = 10) {
  const source = threadByKey(h.scenario, key);
  const root = source.messages[0]!.id;
  const message = { offsetMinutes: offset - 1, seq: 77 };
  const marker = 'Approved materially different rollout in ' + key;
  h.control.clock.set(minute(offset));
  h.control.timeline.postMessage({ channelId: source.channelId, id: message, threadRoot: root, user: source.messages[1]!.user, text: marker });
  h.llm.script({
    task: 'extract_decisions', match: (input) => JSON.stringify(input).includes(marker),
    output: { candidates: [{
      summary: 'The team now keeps the old field and adds a compatibility alias.', status: 'unresolved',
      proposal_msg_id: 'm1', agreement_msg_ids: [], change_msg_ids: ['m' + (source.messages.length + 1)], mentioned_identifiers: [],
    }] },
  });
  await h.scan('alex');
  return fixtureTs(DEFAULT_RESET_AT, message);
}

function setLink(h: GoldenHarness, id: number, action: 'confirm' | 'reject') {
  const link = h.queries.getLink('alex', id, h.control.clock.now())!;
  return h.human.reviewLink(h.ctx('alex'), {
    linkId: id, action, expectedVersion: link.version, decisionVersionId: link.binding.decisionVersionId,
    threadObservationId: link.binding.threadObservationId!, prObservationId: link.binding.prObservationId!,
  });
}

function pushProfilePr(h: GoldenHarness, offset: number, material = false) {
  h.control.clock.set(minute(offset));
  const { number } = prByKey(h.scenario, 'A');
  const headFiles = [...h.scenario.prFiles.get(number)!].map(([path, original]) => ({
    path, content: path.endsWith('openapi.yaml') ? (material ? original.replaceAll('display_name', 'preferred_name') : original) : original + '// spelling correction',
  }));
  h.control.timeline.pushPr({ number, headFiles });
  return number;
}

async function warmKnownProfilePr(h: GoldenHarness) {
  await h.scan('alex');
  await h.catchup('alex', 1);
  const pr = prByKey(h.scenario, 'B');
  h.control.clock.set(minute(1));
  h.control.timeline.editPrBody({ number: pr.number, body: pr.body });
  h.control.clock.set(minute(2));
  await h.catchup('alex', 1);
  return pr.number;
}

const decisionQueue = (h: GoldenHarness, persona: string, tab: 'needs_review' | 'resolved' = 'needs_review') =>
  h.queries.getReviewQueue(persona, { tab, type: 'all' }, h.control.clock.now());

describe("Decisions, links, assessments and the queue", () => {
  it('§14.2 reuses the decision ID and human status after a nonmaterial re-read', async () => {
    const h = await harness();
    await h.scan('alex');
    const source = threadByKey(h.scenario, 'T1');
    const root = source.messages[0]!.id;
    const first = h.queries.getDecisionDetail('alex', t1Decision, h.control.clock.now())!;
    h.control.clock.set(minute(5));
    h.control.timeline.postMessage({ channelId: source.channelId, id: { offsetMinutes: 3, seq: 50 }, threadRoot: root, user: source.messages[1]!.user, text: 'Thanks for the update.' });
    await h.scan('alex');
    const after = h.queries.getDecisionDetail('alex', t1Decision, h.control.clock.now())!;
    expect(after.status).toMatchObject({ sm: 'confirmed', flags: [] });
    expect(after.readings.current).toEqual(first.readings.current);
    expect(h.queries.listDecisions('alex', h.control.clock.now()).filter((decision) => decision.rootTs === fixtureTs(DEFAULT_RESET_AT, root))).toHaveLength(1);
  });
  it('§14.7 keeps a resolved impact after a typo-only push and requeues it after a contract change', async () => {
    const h = await harness({ llm: 'drafts' });
    const original = profileCard(h, await h.catchup('alex', 1));
    resolve(h, original);
    pushProfilePr(h, 10);
    const typo = profileCard(h, await h.catchup('alex', 1));
    expect(typo.pr.headSha).not.toBe(original.pr.headSha);
    expect(typo.impact.assessmentId).toBe(original.impact.assessmentId);
    expect(typo.review.state).toBe('resolved');
    pushProfilePr(h, 20, true);
    const changed = profileCard(h, await h.catchup('alex', 1));
    expect(changed.impact.assessmentId).not.toBe(original.impact.assessmentId);
    expect(changed.review).toMatchObject({ state: 'needs_review', updatedSinceReview: true });
  });
  it('§14.10 shows Changed since analysis after editing a cited message at the same timestamp', async () => {
    const h = await harness();
    const source = threadByKey(h.scenario, 'T1');
    const before = h.queries.getDecisionDetail('alex', t1Decision, h.control.clock.now())!;
    h.control.timeline.editMessage({ channelId: source.channelId, id: source.messages[0]!.id, text: 'Proposal with corrected spelling.' });
    await h.scan('alex');
    const after = h.queries.getDecisionDetail('alex', t1Decision, h.control.clock.now())!;
    expect(after.readings.current.versionId).toBe(before.readings.current.versionId);
    expect(after.status).toMatchObject({ sm: 'confirmed', flags: ['changed_since_analysis'] });
  });
  it('§14.17 rechecks an idle PR after a material component-file change', async () => {
    const h = await harness();
    const original = profileCard(h, await h.catchup('alex', 1));
    resolve(h, original);
    const citation = original.impact.citations[0]!;
    h.control.clock.set(minute(60));
    h.control.timeline.changeDefaultBranchFile({ path: citation.path, content: 'export const read = (profile: { user_name: string }) => profile.user_name;' });
    const refreshed = profileCard(h, await h.catchup('alex', 1));
    expect(refreshed.impact.assessmentId).not.toBe(original.impact.assessmentId);
    expect(refreshed.review).toMatchObject({ state: 'needs_review', updatedSinceReview: true });
    expect(refreshed.flags).toContainEqual(expect.objectContaining({ flag: 'updated_since_review' }));
  });
  it('§14.29 keeps the earlier verifier on A, and only a new action confirms materially different B', async () => {
    const h = await harness();
    const a = detail(h);
    await changeReading(h, 'T1');
    const b = detail(h);
    expect(b.readings).toMatchObject({ earlier: { versionId: a.readings.current.versionId, attribution: { by: { displayName: 'Priya' } } }, current: { humanStatus: null } });
    expect(b.status.flags).toEqual(['changed_since_confirmed']);
    expect(setStatus(h, b, 'confirmed').ok).toBe(true);
    const after = detail(h);
    expect(after.readings.current).toMatchObject({ humanStatus: 'confirmed', versionId: b.readings.current.versionId, attribution: { by: { displayName: 'Alex' } } });
    expect(h.human.undo(h.ctx('alex'), { entityType: 'decision', entityId: t1Decision, expectedVersion: after.version }).ok).toBe(true);
    expect(detail(h).readings.earlier).toMatchObject({ humanStatus: 'confirmed', attribution: { by: { displayName: 'Priya' } } });
    expect(detail(h).readings.current.versionId).toBe(b.readings.current.versionId);
  });
  it('§14.35 projects per-type counts and destinations, with shared review state for two personas', async () => {
    const h = await harness();
    await h.catchup('alex', 1);
    const alex = decisionQueue(h, 'alex');
    const priya = decisionQueue(h, 'priya');
    expect(alex.items.map((entry) => entry.type)).toEqual(expect.arrayContaining(['impact', 'link', 'decision']));
    expect(priya.counts.needs_review).toMatchObject({ impact: 0, decision: alex.counts.needs_review.decision, link: alex.counts.needs_review.link });
    expect(alex.items.every((entry) => entry.destination.screen === (entry.type === 'impact' ? 'catchup' : 'decisions'))).toBe(true);
    const id = decisionIdFor(h, 'T2');
    const row = detail(h, id);
    expect(h.human.setDecisionStatus(h.ctx('priya'), {
      decisionId: id, versionId: row.setStatus!.versionId, observationId: row.setStatus!.observationId,
      expectedVersion: row.version, status: 'unresolved', supersededBy: null,
    }).ok).toBe(true);
    for (const persona of ['alex', 'priya']) {
      expect(decisionQueue(h, persona).items.some((entry) => entry.type === 'decision' && entry.item.id === id)).toBe(false);
      expect(decisionQueue(h, persona, 'resolved').items.some((entry) => entry.type === 'decision' && entry.item.id === id)).toBe(true);
    }
  });
  it('§14.39 judges a later Scan reading against an idle relevant PR without another impact call', async () => {
    const h = await harness();
    await h.catchup('alex', 1);
    const t1 = threadByKey(h.scenario, 'T1');
    const root = t1.messages[0]!.id;
    h.control.clock.set(minute(5));
    h.control.timeline.postMessage({ channelId: t1.channelId, id: { offsetMinutes: 3, seq: 50 }, threadRoot: root, user: t1.messages[1]!.user, text: 'The revised display_name rollout is agreed.' });
    h.llm.script({
      task: 'extract_decisions', match: (input) => JSON.stringify(input).includes('revised display_name rollout'),
      output: { candidates: [{
        summary: 'Use display_name for the revised rollout of GET /users/{id}.', status: 'likely_agreed',
        proposal_msg_id: 'm1', agreement_msg_ids: ['m3'], change_msg_ids: ['m3'], mentioned_identifiers: ['display_name'],
      }] },
    });
    h.llm.script({
      task: 'judge_link', match: (input) => JSON.stringify(input).includes('revised rollout'),
      output: { judgments: [{ decision_id: 'd1', agreement: 'unrelated', rationale: 'The new rollout is not visible in this change.', evidence_ids: [] }] },
    });
    await h.scan('alex');
    const version = h.queries.getDecisionDetail('alex', t1Decision, h.control.clock.now())!.readings.current.versionId;
    h.llm.clear();
    const caught = await h.catchup('alex', 1);
    expect(caught.status).toBe('ready');
    expect(h.llm.calls().some((call) => call.task === 'judge_link' && JSON.stringify(call.input).includes('revised rollout'))).toBe(true);
    expect(h.llm.calls().filter((call) => call.task === 'explain_impact')).toHaveLength(0);
    const links = h.queries.listLinks('alex', h.control.clock.now()).filter((link) => link.decision.id === t1Decision && link.pr.number === prByKey(h.scenario, 'A').number);
    expect(links).toHaveLength(1);
    expect(links[0]?.binding.decisionVersionId).toBe(version);
  });
  it('§14.40 shares one high-confidence link across tasks and records an unrelated judge disagreement', async () => {
    const h = await harness();
    h.llm.script({ task: 'judge_link', match: (input) => JSON.stringify(input).includes('display_name'),
      output: { judgments: [{ decision_id: 'd1', agreement: 'unrelated', rationale: 'The semantic check found no match.', evidence_ids: [] }] } });
    const first = profileCard(h, await h.catchup('alex', 1));
    expect(first.discussion).toMatchObject({ kind: 'linked', link: { confidence: 'high', flags: ['signals_disagree'], signals: expect.arrayContaining(['explicit_reference', 'endpoint_overlap', 'cited_field_use']) } });
    const mapping = h.queries.listMappings('alex', h.control.clock.now()).find((item) => item.id === first.component.id)!;
    expect(h.human.updateMapping(h.ctx('alex'), { ...mapping, componentId: mapping.id, expectedVersion: mapping.version, taskIds: [...mapping.taskIds, 4] }).ok).toBe(true);
    await h.catchup('alex', 4);
    const pr = first.pr.number;
    const alex = h.queries.listLinks('alex', h.control.clock.now()).find((link) => link.decision.id === t1Decision && link.pr.number === pr)!;
    const sam = h.queries.listLinks('sam', h.control.clock.now()).find((link) => link.id === alex.id)!;
    expect(sam).toMatchObject({ confidence: alex.confidence, signals: alex.signals, state: alex.state, rationale: alex.rationale });
    expect(alex.signals).not.toContain('cited_field_use');
  });
  it('§14.41 a material receiver edit needs verification, and verifying changes no review or assessment', async () => {
    const h = await harness();
    const original = profileCard(h, await h.catchup('alex', 1));
    const mapping = h.queries.getMapping('alex', original.component.id, h.control.clock.now())!;
    expect(mapping.status).toBe('verified');
    expect(h.human.updateMapping(h.ctx('alex'), {
      ...mapping, componentId: mapping.id, expectedVersion: mapping.version,
      endpoints: mapping.endpoints.map((endpoint) => ({ ...endpoint, responseIdentifiers: ['wrongReceiver'] })),
    }).ok).toBe(true);
    expect(h.queries.getImpactByReviewId('alex', original.review.itemId, h.control.clock.now())?.flags.map(({ flag }) => flag)).toContain('dependency_not_verified');
    const changed = h.queries.getMapping('alex', mapping.id, h.control.clock.now())!;
    expect(changed.status).toBe('not_verified');
    const before = h.queries.getImpactByReviewId('alex', original.review.itemId, h.control.clock.now())!;
    expect(h.human.verifyMapping(h.ctx('alex'), { componentId: mapping.id, action: 'verify', expectedVersion: changed.version }).ok).toBe(true);
    const after = h.queries.getImpactByReviewId('alex', original.review.itemId, h.control.clock.now())!;
    expect(after.flags.map(({ flag }) => flag)).not.toContain('dependency_not_verified');
    expect(after.review).toEqual(before.review);
    expect(after.impact.assessmentId).toBe(before.impact.assessmentId);
  });
  it('§14.42 requeues a rejected link for material B, keeps rejection history and preserves a link across a nonmaterial reconfirmation', async () => {
    const h = await harness();
    await h.catchup('alex', 1);
    const id = h.queries.listLinks('alex', h.control.clock.now()).find((link) => link.decision.id === t1Decision)!.id;
    expect(setLink(h, id, 'reject').ok).toBe(true);
    await changeReading(h, 'T1');
    const queue = () => h.queries.getReviewQueue('alex', { tab: 'needs_review', type: 'link' }, h.control.clock.now()).items;
    expect(queue()).toContainEqual(expect.objectContaining({ type: 'link', item: expect.objectContaining({ id, state: 'rejected', flags: ['decision_changed'] }) }));
    expect(h.queries.getHistory('alex', { entityType: 'pr_link', entityId: String(id) }).some((event) => event.action === 'reject')).toBe(true);
    expect(setStatus(h, detail(h), 'confirmed').ok).toBe(true);
    expect(setLink(h, id, 'confirm').ok).toBe(true);
    const source = threadByKey(h.scenario, 'T1');
    h.control.timeline.editMessage({ channelId: source.channelId, id: source.messages[0]!.id, text: 'Small wording correction.' });
    await h.scan('alex');
    expect(detail(h).status.flags).toContain('changed_since_analysis');
    expect(setStatus(h, detail(h), 'confirmed').ok).toBe(true);
    expect(h.queries.getLink('alex', id, h.control.clock.now())).toMatchObject({ state: 'confirmed', flags: [] });
    expect(queue().some((entry) => entry.type === 'link' && entry.item.id === id)).toBe(false);
  });
  it.each(['rules', 'model', 'prompt'] as const)('§14.43 and §14.55 recheck idle PRs when %s changes', async (changed) => {
    const dir = mkdtempSync(join(tmpdir(), 'caac-policy-'));
    tempDirs.push(dir);
    const h = await harness({ llm: 'drafts', databaseFile: join(dir, 'state.sqlite') });
    const original = profileCard(h, await h.catchup('alex', 1));
    resolve(h, original);
    await h.restart(changed === 'rules' ? { rules: (rules) => ({ ...rules, rulesVersion: 'r999' }) }
      : changed === 'model' ? { limits: (limits) => ({ ...limits, llm: { ...limits.llm, model: { fixture: 'fixture-model-2' } } }) }
        : { prompts: (prompts) => ({ ...prompts, explain_impact: { ...prompts.explain_impact, version: 'explain_impact@2' } }) });
    h.control.clock.set(minute(5));
    h.llm.clear();
    const next = profileCard(h, await h.catchup('alex', 1));
    expect(h.llm.calls().some(({ task }) => task === 'explain_impact')).toBe(true);
    if (changed === 'rules') {
      expect(next.impact.assessmentId).not.toBe(original.impact.assessmentId);
      expect(next.review.state).toBe('needs_review');
    } else {
      expect(next.impact.assessmentId).toBe(original.impact.assessmentId);
      expect(next.review.state).toBe('resolved');
      expect(next.impact.explanation.state).toBe('ready');
    }
  });
  it('§14.48 an outdated path is shown as unverified, then the repaired mapping can be verified without re-analysis', async () => {
    const h = await harness();
    const original = profileCard(h, await h.catchup('alex', 1));
    const mapping = h.queries.getMapping('alex', original.component.id, h.control.clock.now())!;
    const path = mapping.paths[0]!;
    h.control.clock.set(minute(10));
    h.control.timeline.changeDefaultBranchFile({ path, content: null });
    await h.catchup('alex', 1);
    const outdated = h.queries.getMapping('alex', mapping.id, h.control.clock.now())!;
    expect(outdated.status).toBe('outdated');
    expect(h.queries.getImpactByReviewId('alex', original.review.itemId, h.control.clock.now())?.flags.map(({ flag }) => flag)).toContain('dependency_not_verified');
    h.control.timeline.changeDefaultBranchFile({ path, content: h.scenario.mainFiles.get(path)! });
    expect(h.human.updateMapping(h.ctx('alex'), { ...outdated, paths: [...outdated.paths, 'frontend/src/hooks/useUserProfile.ts'], componentId: mapping.id, expectedVersion: outdated.version }).ok).toBe(true);
    const repaired = h.queries.getMapping('alex', mapping.id, h.control.clock.now())!;
    const assessmentId = h.queries.getImpactByReviewId('alex', original.review.itemId, h.control.clock.now())?.impact.assessmentId;
    h.llm.clear();
    expect(h.human.verifyMapping(h.ctx('alex'), { componentId: mapping.id, action: 'verify', expectedVersion: repaired.version }).ok).toBe(true);
    const after = h.queries.getImpactByReviewId('alex', original.review.itemId, h.control.clock.now())!;
    expect(after.flags.map(({ flag }) => flag)).not.toContain('dependency_not_verified');
    expect(after.impact.assessmentId).toBe(assessmentId);
    expect(h.llm.calls()).toEqual([]);
  });
  it('§14.49 restores the analysis flag on undo and prefers the material-change flag when a new reading arrives', async () => {
    const h = await harness();
    const source = threadByKey(h.scenario, 'T1');
    h.control.timeline.editMessage({ channelId: source.channelId, id: source.messages[0]!.id, text: 'Corrected text still at the same timestamp.' });
    await h.scan('alex');
    expect(detail(h).status.flags).toEqual(['changed_since_analysis']);
    expect(setStatus(h, detail(h), 'confirmed').ok).toBe(true);
    expect(detail(h).status.flags).toEqual([]);
    expect(h.human.undo(h.ctx('alex'), { entityType: 'decision', entityId: t1Decision, expectedVersion: detail(h).version }).ok).toBe(true);
    expect(detail(h).status.flags).toEqual(['changed_since_analysis']);
    await changeReading(h, 'T1');
    expect(detail(h).status.flags).toEqual(['changed_since_confirmed']);
    expect(detail(h).status.chips.some(({ key }) => key === 'status.changed_since_confirmed')).toBe(true);
  });
  it.each(['confirm', 'reject'] as const)('§14.51 labels a link decided with %s for the earlier reading', async (action) => {
    const h = await harness();
    await h.catchup('alex', 1);
    const id = h.queries.listLinks('alex', h.control.clock.now()).find((link) => link.decision.id === t1Decision)!.id;
    expect(setLink(h, id, action).ok).toBe(true);
    await changeReading(h, 'T1');
    const link = h.queries.getLink('alex', id, h.control.clock.now())!;
    expect(link.flags).toContain('decision_changed');
    expect(link.chips.map(({ key }) => key)).toContain(action === 'confirm' ? 'link.confirmed_earlier' : 'link.rejected_earlier');
    if (action === 'confirm') expect(link.headline.map(({ key }) => key)).toContain('link.headline_decision_changed');
  });
  it('§14.53 rotates capped idle-PR pairs after storing an unrelated result and keeps it hidden', async () => {
    const h = await harness({ limits: (limits) => ({ ...limits, links: { ...limits.links, knownRelevantPrCap: 1, judgingCapPerRun: 1 } }) });
    const known = await warmKnownProfilePr(h);
    const [pr] = h.queries.getKnownRelevantPrs(1, 1);
    expect(pr).toBe(known);
    await changeReading(h, 'T1', 10);
    await changeReading(h, 'T2', 20);
    const waiting = () => h.queries.getPairsToJudge([pr!], 20).map(({ decisionId }) => decisionId);
    const second = decisionIdFor(h, 'T2');
    expect(waiting()).toEqual([t1Decision, second]);
    h.llm.script({
      task: 'judge_link', match: (input) => JSON.stringify(input).includes('different rollout'),
      output: (input: unknown) => ({ judgments: [{
        decision_id: 'd1', agreement: JSON.stringify(input).includes('rollout in T1') ? 'unrelated' : 'implements',
        rationale: 'The revision was compared against the PR.', evidence_ids: ['d1-m1'],
      }] }),
    });
    h.llm.clear();
    await h.catchup('alex', 1);
    expect(h.llm.calls().filter(({ task }) => task === 'judge_link')).toHaveLength(1);
    expect(waiting()).toEqual([second]);
    expect(h.queries.listLinks('alex', h.control.clock.now()).some((link) => link.decision.id === t1Decision && link.pr.number === pr)).toBe(false);
    h.control.clock.set(minute(30));
    h.llm.clear();
    await h.catchup('alex', 1);
    expect(waiting()).toEqual([]);
    expect(h.llm.calls().filter(({ task }) => task === 'judge_link')).toHaveLength(1);
    expect(h.queries.listLinks('alex', h.control.clock.now()).some((link) => link.decision.id === second && link.pr.number === pr)).toBe(true);
  });
  it('§14.54 counts a confirmed shared link and a resolved decision for both personas', async () => {
    const h = await harness();
    await h.catchup('alex', 1);
    const link = h.queries.listLinks('alex', h.control.clock.now()).find((item) => item.decision.id === t1Decision)!;
    const confirm = h.human.reviewLink(h.ctx('alex'), {
      action: 'confirm', linkId: link.id, decisionVersionId: link.binding.decisionVersionId, expectedVersion: link.version,
      threadObservationId: link.binding.threadObservationId!, prObservationId: link.binding.prObservationId!,
    });
    expect(confirm.ok).toBe(true);
    for (const persona of ['alex', 'priya']) {
      const resolved = h.queries.getReviewQueue(persona, { tab: 'resolved', type: 'all' }, h.control.clock.now());
      expect(resolved.counts.resolved).toMatchObject({ decision: 1, link: 1 });
      expect(resolved.items.some((entry) => entry.type === 'link' && entry.item.id === link.id)).toBe(true);
    }
  });
  it('§14.66 refreshes expired Slack evidence without flagging an unrelated reply, then flags a cited edit', async () => {
    const h = await harness({ limits: (limits) => ({ ...limits, evidence: { ...limits.evidence, ttlMinutes: 1 } }) });
    const source = threadByKey(h.scenario, 'T1');
    const root = source.messages[0]!;
    const browser = new Browser(h.app);
    await browser.login('alex');
    const path = '/api/evidence/' + encodeEvidenceRef({ kind: 'slack_msg', channel: source.channelId, ts: fixtureTs(DEFAULT_RESET_AT, root.id) });
    h.control.clock.set(minute(10));
    h.control.timeline.postMessage({ channelId: source.channelId, id: { offsetMinutes: 4, seq: 80 }, threadRoot: root.id, user: root.user, text: 'Thanks.' });
    expect((await browser.get(path)).json()).toMatchObject({ digestStatus: 'same' });
    expect((await browser.get('/api/decisions/DEC-1')).json()).toMatchObject({ status: { flags: [] } });
    h.control.clock.set(minute(20));
    h.control.timeline.editMessage({ channelId: source.channelId, id: root.id, text: 'Edited during the second TTL window.' });
    expect((await browser.get(path)).json()).toMatchObject({ digestStatus: 'changed' });
    expect((await browser.get('/api/decisions/DEC-1')).json()).toMatchObject({ status: { flags: ['changed_since_analysis'] } });
  });
  it('§14.67 attributes the earlier Unresolved judgment and labels B as changed since reviewed', async () => {
    const h = await harness();
    await h.scan('alex');
    const id = decisionIdFor(h, 'T2');
    expect(setStatus(h, detail(h, id), 'unresolved').ok).toBe(true);
    await changeReading(h, 'T2');
    const b = detail(h, id);
    expect(b.readings.earlier).toMatchObject({ humanStatus: 'unresolved', heading: { key: 'reading.marked_unresolved_by' }, attribution: { by: { displayName: 'Alex' } } });
    expect(b.status).toMatchObject({ sm: 'candidate', flags: ['changed_since_reviewed'] });
  });
  it('§14.68 judges the newer version of a confirmed pair once under the cap and preserves the earlier binding', async () => {
    const h = await harness({ limits: (limits) => ({ ...limits, links: { ...limits.links, knownRelevantPrCap: 1, judgingCapPerRun: 1 } }) });
    const pr = await warmKnownProfilePr(h);
    const decisionId = decisionIdFor(h, 'T2');
    const initial = h.queries.listLinks('alex', h.control.clock.now()).find((link) => link.decision.id === decisionId && link.pr.number === pr)!;
    expect(setLink(h, initial.id, 'confirm').ok).toBe(true);
    await changeReading(h, 'T2');
    h.llm.script({ task: 'judge_link', match: (input) => JSON.stringify(input).includes('rollout in T2'),
      output: { judgments: [{ decision_id: 'd1', agreement: 'unrelated', rationale: 'The old PR does not implement the new reading.', evidence_ids: [] }] } });
    h.llm.clear();
    await h.catchup('alex', 1);
    expect(h.llm.calls().filter(({ task }) => task === 'judge_link')).toHaveLength(1);
    const confirmed = h.queries.getLink('alex', initial.id, h.control.clock.now())!;
    expect(confirmed).toMatchObject({ state: 'confirmed', decided: { by: { displayName: 'Alex' } }, flags: ['decision_changed'] });
    expect(h.queries.getPairsToJudge([pr], 20).some((pair) => pair.decisionId === decisionId)).toBe(false);
    h.control.clock.set(minute(20));
    h.llm.clear();
    await h.catchup('alex', 1);
    expect(h.llm.calls().filter(({ task }) => task === 'judge_link')).toHaveLength(0);
  });
  it('§14.69 suggests a previously hidden pair after the PR gains an explicit DEC-1 reference', async () => {
    const h = await harness();
    const pr = prByKey(h.scenario, 'B').number;
    await h.catchup('alex', 1);
    const link = () => h.queries.listLinks('alex', h.control.clock.now()).find((item) => item.decision.id === t1Decision && item.pr.number === pr);
    expect(link()).toBeUndefined();
    h.control.clock.set(minute(5));
    h.control.timeline.editPrBody({ number: pr, body: 'This change explicitly implements DEC-1.' });
    h.llm.script({ task: 'judge_link', match: (input) => JSON.stringify(input).includes('explicitly implements DEC-1'),
      output: { judgments: [{ decision_id: 'd1', agreement: 'unrelated', rationale: 'No additional semantic evidence.', evidence_ids: [] }] } });
    await h.catchup('alex', 1);
    expect(link()).toMatchObject({ state: 'suggested', confidence: 'high', signals: expect.arrayContaining(['explicit_reference']) });
  });
  it('§14.71 re-confirming a nonmaterial edit keeps the link Resolved for both personas', async () => {
    const h = await harness();
    await h.scan('alex');
    await h.catchup('alex', 1);
    const id = h.queries.listLinks('alex', h.control.clock.now()).find((link) => link.decision.id === t1Decision)!.id;
    expect(setLink(h, id, 'confirm').ok).toBe(true);
    const counts = (persona: string) => decisionQueue(h, persona, 'resolved').counts;
    const before = ['alex', 'priya'].map(counts);
    const source = threadByKey(h.scenario, 'T1');
    h.control.timeline.editMessage({ channelId: source.channelId, id: source.messages[0]!.id, text: 'Small correction to the existing phrasing.' });
    await h.scan('alex');
    expect(setStatus(h, detail(h), 'confirmed').ok).toBe(true);
    expect(['alex', 'priya'].map(counts)).toEqual(before);
    expect(decisionQueue(h, 'priya', 'resolved').items.some((entry) => entry.type === 'link' && entry.item.id === id)).toBe(true);
  });
  it('§14.73 retries a failed assessment through the polled HTTP route without changing the window', async () => {
    const h = await harness();
    h.llm.script({ task: 'explain_impact', match: (input) => JSON.stringify(input).includes('display_name'), output: {}, times: 2 });
    const failed = await h.catchup('alex', 1);
    const card = profileCard(h, failed);
    expect(card.impact.explanation.state).toBe('failed');
    const input = { prNumber: card.pr.number, componentId: card.component.id, taskId: card.taskId, runId: failed.runId };
    const browser = new Browser(h.app);
    await browser.login('priya');
    expect((await browser.post('/api/assessments/retry', input)).statusCode).toBe(404);
    await browser.login('alex');
    const before = h.queries.getCursor('alex', 1);
    h.control.counters.reset();
    const response = await browser.post('/api/assessments/retry', input);
    expect(response.statusCode).toBe(202);
    const runId = response.json().runId;
    await expect.poll(async () => (await browser.get(`/api/runs/${runId}`)).json().status).toBe('ready');
    const explained = (await browser.get(`/api/runs/${runId}`)).json();
    expect(explained).toMatchObject({ kind: 'explain', cards: [{ kind: 'impact', impact: { explanation: { state: 'ready' } } }] });
    expect(h.control.counters.count('llm', 'explain_impact')).toBe(1);
    expect(h.queries.getCursor('alex', 1)).toEqual(before);
    expect(h.queries.getCatchupView('alex', 1, h.control.clock.now())).toMatchObject({ runId: failed.runId, window: failed.window });
  });
  it('§14.77 re-surfaces a pair rejected at H1 after an H2 match and preserves the rejection', async () => {
    const h = await harness({ llm: 'drafts' });
    await h.catchup('alex', 1);
    const id = h.queries.listLinks('alex', h.control.clock.now()).find((link) => link.decision.id === t1Decision)!.id;
    expect(setLink(h, id, 'reject').ok).toBe(true);
    pushProfilePr(h, 10);
    await h.catchup('alex', 1);
    const link = h.queries.getLink('alex', id, h.control.clock.now())!;
    expect(link).toMatchObject({ state: 'rejected', flags: ['pr_changed_since_rejected'] });
    expect(decisionQueue(h, 'priya').items.some((entry) => entry.type === 'link' && entry.item.id === id)).toBe(true);
  });
  it('§14.78 looking at H2 evidence alone does not resurface a rejected pair until H2 is judged', async () => {
    const h = await harness({ llm: 'drafts' });
    await h.catchup('alex', 1);
    const first = h.queries.listLinks('alex', h.control.clock.now()).find((link) => link.decision.id === t1Decision)!;
    expect(setLink(h, first.id, 'reject').ok).toBe(true);
    pushProfilePr(h, 10);
    const browser = new Browser(h.app);
    await browser.login('alex');
    expect((await browser.post('/api/evidence/retry', { itemRef: { type: 'link', id: String(first.id) }, epoch: h.epoch() })).statusCode).toBe(200);
    const get = () => h.queries.getLink('alex', first.id, h.control.clock.now())!;
    expect(get().pr.headSha).not.toBe(first.pr.headSha);
    expect(get().flags).toEqual([]);
    await h.catchup('alex', 1);
    expect(get().flags).toEqual(['pr_changed_since_rejected']);
  });
  it.each([
    ['T1', 'confirmed', 'new_since_confirmed'],
    ['T2', 'unresolved', 'new_since_reviewed'],
  ] as const)('§14.81 tags new cited evidence according to the earlier %s reading', async (key, status, tag) => {
    const h = await harness();
    await h.scan('alex');
    const id = decisionIdFor(h, key);
    if (status === 'unresolved') expect(setStatus(h, detail(h, id), status).ok).toBe(true);
    const ts = await changeReading(h, key);
    expect(detail(h, id).thread.messages).toContainEqual(expect.objectContaining({ ts, tags: [tag] }));
  });
  it('§14.82 offers fresh review options after a material change to a Not a decision reading', async () => {
    const h = await harness();
    await h.scan('alex');
    const id = decisionIdFor(h, 'T2');
    expect(setStatus(h, detail(h, id), 'not_a_decision').ok).toBe(true);
    const earlier = detail(h, id);
    await changeReading(h, 'T2');
    const next = detail(h, id);
    expect(next.readings.earlier).toMatchObject({ versionId: earlier.readings.current.versionId, humanStatus: 'not_a_decision' });
    expect(next.allowedActions.find(({ action }) => action === 'set_status')?.options).toEqual(['confirmed', 'unresolved', 'not_a_decision']);
    expect(h.queries.getHistory('alex', { entityType: 'decision', entityId: id }).some((event) => event.action === 'set_status')).toBe(true);
  });
  it('§14.84 a stale saved impact gets CHANGED with the authoritative assessment and bindings', async () => {
    const h = await harness();
    const old = profileCard(h, await h.catchup('alex', 1));
    const mapping = h.queries.listMappings('alex', h.control.clock.now()).find((item) => item.id === old.component.id)!;
    expect(h.human.updateMapping(h.ctx('alex'), { ...mapping, componentId: mapping.id, expectedVersion: mapping.version, taskIds: [...mapping.taskIds, 4] }).ok).toBe(true);
    h.control.clock.set(minute(10));
    h.control.timeline.changeDefaultBranchFile({ path: mapping.paths[0]!, content: 'export const read = (profile: { user_name: string }) => profile.user_name;' });
    const updated = profileCard(h, await h.catchup('alex', 4));
    expect(updated.impact.assessmentId).not.toBe(old.impact.assessmentId);
    const browser = new Browser(h.app);
    await browser.login('alex');
    const response = await browser.post('/api/review-items/' + old.review.itemId + '/actions', {
      action: 'confirm', assessmentId: old.impact.assessmentId, expectedVersion: old.review.version, epoch: h.epoch(),
    });
    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ error: { code: 'CHANGED', current: { item: {
      kind: 'impact', impact: { assessmentId: updated.impact.assessmentId }, allowedActions: expect.any(Array),
    } } } });
  });
  it.each([
    ['closed', 'pr_state.closed_not_merged'],
    ['non-main merge', 'pr_state.merged_not_main'],
  ])('§14.86 shows a neutral classification beside a %s', async (state, key) => {
    const h = await harness();
    const number = prByKey(h.scenario, 'A').number;
    h.control.clock.set(minute(5));
    if (state === 'closed') h.control.timeline.setPrState({ number, state: 'closed' });
    else h.control.timeline.mergePr({ number, into: 'release/demo', mode: 'merge' });
    const card = profileCard(h, await h.catchup('alex', 1));
    expect(card.pr.stateLabel.key).toBe(key);
    expect(card.impact).toMatchObject({ classification: 'potentially_breaking', classificationChip: { tone: 'neutral' } });
  });
  it.each(['unresolved', 'not_a_decision', 'superseded'] as const)('§14.89 reaffirms %s only for the current evidence observation', async (status) => {
    const h = await harness();
    await h.scan('alex');
    const key = status === 'superseded' ? 'T1' : 'T2';
    const id = decisionIdFor(h, key);
    const nextId = status === 'superseded' ? decisionIdFor(h, 'T2') : null;
    expect(setStatus(h, detail(h, id), status, nextId).ok).toBe(true);
    const source = threadByKey(h.scenario, key);
    h.control.timeline.editMessage({ channelId: source.channelId, id: source.messages[0]!.id, text: 'First evidence correction.' });
    await h.scan('alex');
    const stale = detail(h, id);
    h.control.timeline.editMessage({ channelId: source.channelId, id: source.messages[0]!.id, text: 'Second evidence correction.' });
    await h.scan('alex');
    expect(setStatus(h, stale, status, nextId)).toMatchObject({ ok: false, code: 'CHANGED' });
    expect(detail(h, id).status.flags).toEqual(['changed_since_analysis']);
    expect(setStatus(h, detail(h, id), status, nextId).ok).toBe(true);
    expect(detail(h, id).status.flags).toEqual([]);
  });
  it('§14.90 preserves a Suggested link on judge failure, hides it after unrelated, then resurfaces it on explicit evidence', async () => {
    const h = await harness();
    await h.catchup('alex', 1);
    const decision = decisionIdFor(h, 'T2');
    const number = prByKey(h.scenario, 'B').number;
    const get = () => h.queries.listLinks('alex', h.control.clock.now()).find((row) => row.decision.id === decision && row.pr.number === number);
    expect(get()?.state).toBe('suggested');
    h.control.clock.set(minute(5));
    h.control.timeline.editPrBody({ number, title: 'Neutral revision before the judgment fault', body: 'Neutral body.' });
    h.llm.script({ task: 'judge_link', match: (input) => JSON.stringify(input).includes('judgment fault'), output: {}, times: 20 });
    await h.catchup('alex', 1);
    expect(get()?.state).toBe('suggested');
    h.control.clock.set(minute(10));
    h.control.timeline.editPrBody({ number, title: 'Neutral revision allowing an unrelated judgment', body: 'Neutral body.' });
    const unrelated = { judgments: [{ decision_id: 'd1', agreement: 'unrelated', rationale: 'There is no evidence of a connection.', evidence_ids: [] }] };
    h.llm.script({ task: 'judge_link', match: (input) => JSON.stringify(input).includes('unrelated judgment'), output: unrelated });
    await h.catchup('alex', 1);
    expect(get()).toBeUndefined();
    h.control.clock.set(minute(15));
    h.control.timeline.editPrBody({ number, body: 'An unrelated judgment is overruled by explicit reference to ' + decision });
    await h.catchup('alex', 1);
    expect(get()).toMatchObject({ state: 'suggested', confidence: 'high' });
  });
});
