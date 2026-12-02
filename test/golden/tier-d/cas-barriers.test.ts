import { afterEach, expect, it } from 'vitest';
import { fixtureTs } from '#shared/fixtures/time.ts';
import { prByKey, threadByKey } from '../../../scripts/fixture-tools.ts';
import { prSubject, threadSubject } from '../../../server/rules/subjects.ts';
import { Browser, ADMIN_CODE } from '../../api/harness.ts';
import { createGoldenHarness, DEFAULT_RESET_AT, type GoldenHarness } from '../harness/index.ts';

const opened: GoldenHarness[] = [];
async function harness() {
  const h = await createGoldenHarness();
  opened.push(h);
  return h;
}
afterEach(async () => {
  while (opened.length) await opened.pop()!.close();
});

it.each(['receiver edit', 'task unlink', 'component edit'] as const)('§14.19 refuses stale impact publication after a %s', async (change) => {
  const h = await harness();
  const mapping = h.queries.listMappings('alex', h.control.clock.now()).find((item) => item.taskIds.includes(1))!;
  const barrier = h.control.barriers.pause({ port: 'llm', method: 'explain_impact' });
  const running = await h.startCatchup('alex', 1);
  await barrier.reached;
  expect(running.snapshot().cards).toContainEqual(expect.objectContaining({ kind: 'impact', impact: expect.objectContaining({ explanation: { state: 'drafting', text: null } }) }));
  try {
    if (change === 'component edit') {
      h.control.clock.advance(1_000);
      h.control.timeline.changeDefaultBranchFile({ path: mapping.paths[0]!, content: 'export const edit = true;' });
      const other = await h.startCatchup('sam', 1);
      await expect.poll(() => other.snapshot().stages.find((stage) => stage.name === 'drafting_impact')?.status).toBe('running');
    } else {
      const input = { ...mapping, componentId: mapping.id, expectedVersion: mapping.version };
      const updated = change === 'task unlink'
        ? { ...input, taskIds: mapping.taskIds.filter((task) => task !== 1) }
        : { ...input, endpoints: mapping.endpoints.map((endpoint) => ({ ...endpoint, responseIdentifiers: ['otherReceiver'] })) };
      expect(h.human.updateMapping(h.ctx('alex'), updated).ok).toBe(true);
    }
  } finally {
    barrier.release();
  }
  const result = await running.finished();
  expect(result.notices).toContainEqual(expect.objectContaining({ kind: 'partial', reasons: expect.arrayContaining(['newer_results_arrived']) }));
  expect(h.queries.getCursor('alex', 1)?.lastCatchupAt).toBeNull();
  if (change === 'receiver edit') {
    const saved = h.queries.getCatchupView('alex', 1, h.control.clock.now());
    expect(result.cards).toContainEqual(expect.objectContaining({ impact: expect.objectContaining({ explanation: { state: 'dropped', text: null } }) }));
    expect(saved.cards).toEqual(result.cards);
  }
});

it('§14.19 keeps the newer same-timestamp Slack edit and discards a delayed old reading', async () => {
  const h = await harness();
  const t = threadByKey(h.scenario, 'T1');
  const root = t.messages[0]!.id;
  const subject = threadSubject(t.channelId, fixtureTs(DEFAULT_RESET_AT, root));
  const barrier = h.control.barriers.pause({ port: 'llm', method: 'extract_decisions' });
  const old = await h.startScan('alex');
  await barrier.reached;
  try {
    const before = h.queries.getCurrentObservation(subject);
    h.control.timeline.editMessage({ channelId: t.channelId, id: root, text: 'Edited proposition for the barrier test' });
    h.llm.script({ task: 'extract_decisions', match: (input) => JSON.stringify(input).includes('Edited proposition'), output: { candidates: [] } });
    const browser = new Browser(h.app, '10.0.0.2');
    await browser.login('priya');
    expect((await browser.post('/api/evidence/retry', { itemRef: { type: 'decision', id: 'DEC-1' }, epoch: h.epoch() })).statusCode).toBe(200);
    expect(h.queries.getCurrentObservation(subject)?.fingerprint).not.toBe(before?.fingerprint);
  } finally {
    barrier.release();
  }
  expect((await old.finished()).status).toBe('partial');
  expect(h.queries.getDecisionDetail('alex', 'DEC-1', h.control.clock.now())?.status.flags).toContain('changed_since_analysis');
});

it('§14.57 and §14.79 keep the cursor when a PR changes between its files and metadata reads', async () => {
  const h = await harness();
  const pr = prByKey(h.scenario, 'A');
  const barrier = h.control.barriers.pause({ port: 'github', method: 'listPullFiles', prNumber: pr.number });
  const old = await h.startCatchup('alex', 1);
  await barrier.reached;
  try {
    h.control.clock.advance(1_000);
    h.control.timeline.editPrBody({ number: pr.number, body: 'Updated body references DEC-1' });
  } finally {
    barrier.release();
  }
  const result = await old.finished();
  expect(result.status).toBe('partial');
  expect(result.cards.some((card) => card.kind === 'impact' && card.pr.number === pr.number)).toBe(false);
  expect(h.queries.getCurrentObservation(prSubject(pr.number))).toBeNull();
  expect(h.queries.getCursor('alex', 1)?.lastCatchupAt).toBeNull();
});

it('§14.72 updates the PR state after merging the same head while preserving its assessment and review', async () => {
  const h = await harness();
  const pr = prByKey(h.scenario, 'A');
  const before = (await h.catchup('alex', 1)).cards.find((card) => card.kind === 'impact' && card.pr.number === pr.number);
  if (before?.kind !== 'impact') throw new Error('Missing impact fixture');
  expect(h.human.reviewItemAction(h.ctx('alex'), {
    itemId: before.review.itemId, action: 'confirm', assessmentId: before.impact.assessmentId, expectedVersion: before.review.version, remind: null,
  }).ok).toBe(true);
  h.control.clock.advance(1_000);
  h.control.timeline.mergePr({ number: pr.number, into: 'main', mode: 'merge' });
  const after = (await h.catchup('alex', 1, { since: DEFAULT_RESET_AT })).cards.find((card) => card.kind === 'impact' && card.pr.number === pr.number);
  expect(after).toMatchObject({ pr: { headSha: before.pr.headSha, state: 'merged' }, impact: { assessmentId: before.impact.assessmentId }, review: { state: 'resolved' } });
});

it('rejects a stale participant and clears a held run when the facilitator resets', async () => {
  const h = await harness();
  const browser = new Browser(h.app);
  const admin = new Browser(h.app, '10.0.0.3');
  await browser.login('alex');
  await admin.login();
  await admin.post('/api/admin/session', { adminCode: ADMIN_CODE });
  const barrier = h.control.barriers.pause({ port: 'llm', method: 'explain_impact' });
  const work = await h.startCatchup('alex', 1);
  await barrier.reached;
  try {
    const reset = await admin.post('/api/admin/reset', { mode: 'fixture', variant: '5a', studyPersonaId: 'alex' });
    expect(reset.statusCode).toBe(200);
    expect((await browser.get(`/api/runs/${work.runId}`)).json()).toMatchObject({ error: { code: 'RESET' } });
  } finally {
    barrier.release();
  }
  expect(h.queries.getCursor('alex', 1)?.lastCatchupAt ?? null).toBeNull();
  expect(h.queries.getCatchupView('alex', 1, h.control.clock.now()).cards).toEqual([]);
});
