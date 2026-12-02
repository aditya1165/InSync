import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { encodeEvidenceRef, type EvidenceRef } from '#shared/evidence.ts';
import { fixtureTime, fixtureTs } from '#shared/fixtures/time.ts';
import { prByKey, threadByKey } from '../../../scripts/fixture-tools.ts';
import { componentSubject } from '../../../server/rules/subjects.ts';
import { Browser, ADMIN_CODE } from '../../api/harness.ts';
import { createGoldenHarness, DEFAULT_RESET_AT, type GoldenHarness, type HarnessOptions } from '../harness/index.ts';

const opened: GoldenHarness[] = [];
const dirs: string[] = [];
async function harness(options?: HarnessOptions) {
  const h = await createGoldenHarness(options);
  opened.push(h);
  return h;
}
afterEach(async () => {
  while (opened.length) await opened.pop()!.close();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const evidencePath = (ref: EvidenceRef) => '/api/evidence/' + encodeEvidenceRef(ref);

it('§14.65 reads a pinned component citation without rolling back the current component observation', async () => {
  const h = await harness();
  const before = (await h.catchup('alex', 1)).cards.find((card) => card.kind === 'impact' && card.impact.citations.length > 0);
  if (before?.kind !== 'impact') throw new Error('Missing impact citation');
  const ref = before.impact.citations[0]!.ref;
  expect(ref.kind).toBe('file_lines');
  const subject = componentSubject(before.component.id);
  const browser = new Browser(h.app);
  await browser.login('alex');
  const old = h.queries.getCurrentObservation(subject);
  if (ref.kind !== 'file_lines') throw new Error('Expected file reference');
  h.control.clock.advance(60_000);
  h.control.timeline.changeDefaultBranchFile({ path: ref.path, content: 'export const replacement = true;' });
  const refreshed = await browser.post('/api/evidence/retry', { itemRef: { type: 'impact', id: String(before.review.itemId) }, epoch: h.epoch() });
  expect(refreshed.statusCode).toBe(200);
  const current = h.queries.getCurrentObservation(subject);
  expect(current?.observationNo).toBeGreaterThan(old!.observationNo);
  const evidence = await browser.get(evidencePath(ref));
  expect(evidence.statusCode).toBe(200);
  expect(evidence.json()).toMatchObject({ availability: 'available', digestStatus: 'same', excerpt: { kind: 'code', sha: ref.sha } });
  expect(h.queries.getCurrentObservation(subject)?.observationNo).toBe(current?.observationNo);
  await browser.login('sam');
  expect((await browser.get(evidencePath(ref))).statusCode).toBe(404);
});

it('§14.76 refreshes current Slack evidence after TTL, including a deleted cited reply and then a deleted thread', async () => {
  const h = await harness({ limits: (limits) => ({ ...limits, evidence: { ...limits.evidence, ttlMinutes: 1 } }) });
  const t = threadByKey(h.scenario, 'T1');
  const root = t.messages[0]!.id;
  const reply = t.messages[1]!.id;
  const browser = new Browser(h.app);
  await browser.login('alex');
  const messageRef = { kind: 'slack_msg' as const, channel: t.channelId, ts: fixtureTs(DEFAULT_RESET_AT, reply) };
  const threadRef = { kind: 'slack_thread' as const, channel: t.channelId, rootTs: fixtureTs(DEFAULT_RESET_AT, root) };
  const rootLink = async () => new URL((await browser.get(evidencePath(threadRef))).json().openOriginal.url);
  expect((await rootLink()).searchParams.get('thread_ts')).toBe(threadRef.rootTs);
  expect((await browser.get(evidencePath(messageRef))).json()).toMatchObject({ availability: 'available', digestStatus: 'same' });
  h.control.clock.advance(120_000);
  h.control.timeline.deleteMessage({ channelId: t.channelId, id: reply });
  expect((await browser.get(evidencePath(messageRef))).json()).toMatchObject({ deleted: true, digestStatus: 'changed', excerpt: null });
  expect((await rootLink()).search).toBe('');
  expect((await browser.get('/api/decisions/DEC-1')).json()).toMatchObject({ status: { flags: ['changed_since_analysis'] } });
  h.control.clock.advance(120_000);
  h.control.timeline.deleteMessage({ channelId: t.channelId, id: root });
  expect((await browser.get(evidencePath(threadRef))).json()).toMatchObject({ deleted: true, excerpt: null });
  const decision = (await browser.get('/api/decisions/DEC-1')).json();
  expect(decision).toMatchObject({ thread: { deleted: true }, allowedActions: expect.arrayContaining([expect.objectContaining({ action: 'set_status', enabled: true })]) });
});

it('§14.80 reloads S-3 evidence state after restart and returns 404 for old run snapshots', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'caac-restart-'));
  dirs.push(dir);
  const h = await harness({ databaseFile: join(dir, 'state.sqlite') });
  const run = await h.catchup('alex', 2);
  await h.restart();
  const browser = new Browser(h.app);
  await browser.login('alex');
  const latest = await browser.get('/api/catchups/latest?taskId=2');
  expect(latest.statusCode).toBe(200);
  expect(latest.json()).toMatchObject({ runId: run.runId, cards: [expect.objectContaining({ evidenceState: 'unavailable' })] });
  expect((await browser.get('/api/runs/' + run.runId)).statusCode).toBe(404);
});

it('§14.12 exports only the study event, subject IDs and a stable session ID to a facilitator', async () => {
  const h = await harness();
  const participant = new Browser(h.app);
  await participant.login('alex');
  const assessment = (await h.catchup('alex', 1)).cards.find((card) => card.kind === 'impact');
  if (!assessment) throw new Error('Missing impact fixture');
  const subject = `assessment:${assessment.impact.assessmentId}`;
  const input = { event: 'expanded_full_evidence', subjectIds: [subject], epoch: h.epoch() };
  expect((await participant.post('/api/study-events', { ...input, subjectIds: ['unverifiedFreeText'] })).statusCode).toBe(400);
  expect((await participant.post('/api/study-events', input)).statusCode).toBe(204);
  expect((await participant.post('/api/study-events', input)).statusCode).toBe(204);
  expect((await participant.get('/api/admin/study-log.csv')).statusCode).toBe(403);
  await participant.post('/api/admin/session', { adminCode: ADMIN_CODE });
  const csv = await participant.get('/api/admin/study-log.csv');
  expect(csv.statusCode).toBe(200);
  const events = csv.payload.trim().split('\n').slice(1);
  expect(events).toHaveLength(2);
  expect(events[0]!.split(',')[1]).toEqual(events[1]!.split(',')[1]);
  expect(events.every((row) => row.includes('expanded_full_evidence') && row.includes(subject))).toBe(true);
});


it('§14.47 reports simultaneous GitHub and Slack page-cap problems once, and uses only the card for no mapping', async () => {
  const capped = await harness({ limits: (limits) => ({ ...limits, slack: { ...limits.slack, historyPageSize: 1, pageCapPerRun: 1 } }) });
  capped.control.faults.inject({ port: 'github', method: 'listPullsUpdatedSince' }, { port: 'github', kind: 'transient', code: 'fixture_timeout' }, 1);
  const partial = await capped.catchup('alex', 1);
  expect(partial.status).toBe('partial');
  expect(partial.notices.filter(({ kind }) => kind === 'partial')).toHaveLength(1);
  expect(partial.notices[0]).toMatchObject({ kind: 'partial', reasons: ['github_unreachable', 'slack_history_too_long'], lines: [
    { key: 'partial.github_unreachable' }, { key: 'partial.slack_history_too_long' }, { key: 'partial.nothing_skipped' },
  ] });
  const limited = await harness();
  for (const mapping of limited.queries.listMappings('alex', limited.control.clock.now()).filter((item) => item.taskIds.includes(1))) {
    expect(limited.human.removeMapping(limited.ctx('alex'), { componentId: mapping.id, expectedVersion: mapping.version }).ok).toBe(true);
  }
  const noMapping = await limited.catchup('alex', 1);
  expect(noMapping).toMatchObject({ status: 'partial', notices: [], cards: [{ kind: 'limited_task_context', allowedActions: [] }] });
});

it('§14.24 serves an untouched picker, an empty task list, and an empty review queue with counts', async () => {
  const h = await harness();
  const browser = new Browser(h.app);
  await browser.login('alex');
  const tasks = (await browser.get('/api/tasks')).json();
  expect(tasks.tasks).toContainEqual(expect.objectContaining({ id: 1, windowStart: null, lastCatchupAt: null }));
  expect((await browser.get('/api/catchups/latest?taskId=1')).json()).toMatchObject({ status: null, cards: [] });
  const queue = (await browser.get('/api/review-queue')).json();
  expect(queue.items).toEqual([]);
  expect(queue.counts.needs_review).toEqual({ all: 0, impact: 0, decision: 0, link: 0 });
  expect(queue.counts.resolved).toMatchObject({ decision: 1 });
  await browser.login('sam');
  expect((await browser.get('/api/tasks')).json().tasks).toEqual([]);
});

it.each([
  ['open', 'pr_state.may_affect_open', 'normal'],
  ['merged', 'pr_state.affects_main_merged', 'normal'],
  ['closed', 'pr_state.closed_not_merged', 'neutral'],
  ['release', 'pr_state.merged_not_main', 'neutral'],
] as const)('§14.24 serves the %s PR-state label with the right classification tone', async (state, key, tone) => {
  const h = await harness();
  const number = prByKey(h.scenario, 'A').number;
  h.control.clock.advance(60_000);
  if (state === 'merged' || state === 'release') h.control.timeline.mergePr({ number, into: state === 'merged' ? 'main' : 'release/demo', mode: 'merge' });
  else h.control.timeline.setPrState({ number, state });
  const run = await h.catchup('alex', 1);
  const card = run.cards.find((item) => item.kind === 'impact' && item.pr.number === number);
  expect(card).toMatchObject({ pr: { stateLabel: { key } }, impact: { classification: state === 'merged' ? 'breaking' : 'potentially_breaking', classificationChip: { tone } } });
});

it('§14.24 keeps deterministic facts and the budget banner in the run and the saved view', async () => {
  const h = await harness({ limits: (limits) => ({ ...limits, spend: { dailyCapUsd: 0 } }) });
  const browser = new Browser(h.app);
  await browser.login('alex');
  const run = await h.catchup('alex', 1);
  expect(run.notices).toContainEqual(expect.objectContaining({ kind: 'budget_paused', label: { key: 'budget.paused', params: {} } }));
  expect(run.cards).toContainEqual(expect.objectContaining({ impact: expect.objectContaining({ classification: 'potentially_breaking', explanation: { state: 'budget_paused', text: null }, certainty: 'impact_uncertain' }) }));
  expect((await browser.get('/api/catchups/latest?taskId=1')).json().notices).toContainEqual(run.notices[0]);
  expect(h.llm.calls()).toEqual([]);
  expect(h.queries.getCursor('alex', 1)?.lastCatchupAt).toBeNull();
});

it('§14.24 distinguishes an initial decision list from partial and failed scans', async () => {
  const h = await harness();
  const browser = new Browser(h.app);
  await browser.login('alex');
  expect((await browser.get('/api/decisions')).json()).toMatchObject({ lastScan: null, channels: expect.any(Array) });
  const t1 = threadByKey(h.scenario, 'T1');
  h.control.faults.inject({ port: 'slack', method: 'readHistory', channelId: t1.channelId }, { port: 'slack', kind: 'transient', code: 'fixture_timeout' }, 1);
  const partial = await h.scan('alex');
  expect(partial.status).toBe('partial');
  expect(partial.notices).toContainEqual(expect.objectContaining({ kind: 'channels_unreadable', label: expect.objectContaining({ key: 'decisions.channels_unreadable' }) }));
  h.control.faults.inject({ port: 'slack', method: 'readHistory' }, { port: 'slack', kind: 'transient', code: 'fixture_timeout' }, null);
  const failed = await h.scan('alex');
  expect(failed.status).toBe('failed');
});

it('§14.24 returns a non-AI All updates view after both discovery sources fail, and an empty Catch-up when recovered', async () => {
  const h = await harness();
  const browser = new Browser(h.app);
  await browser.login('alex');
  const github = h.control.faults.inject({ port: 'github', method: 'listPullsUpdatedSince' }, { port: 'github', kind: 'transient', code: 'fixture_timeout' }, null);
  const slack = h.control.faults.inject({ port: 'slack', method: 'readHistory' }, { port: 'slack', kind: 'transient', code: 'fixture_timeout' }, null);
  const first = await h.catchup('alex', 1);
  expect(first.status).toBe('failed');
  const updates = await browser.get('/api/updates?since=' + encodeURIComponent(first.window.since));
  expect(updates.statusCode).toBe(200);
  expect(updates.json()).toMatchObject({ prs: [], threads: [], problems: expect.arrayContaining([
    expect.objectContaining({ reason: 'github_unreachable' }), expect.objectContaining({ reason: 'slack_unreachable' }),
  ]) });
  expect(h.llm.calls()).toEqual([]);
  github.clear();
  slack.clear();
  h.control.clock.advance(60_000);
  const empty = await h.catchup('alex', 1, { since: fixtureTime(DEFAULT_RESET_AT, 0.5) });
  expect(empty).toMatchObject({ status: 'ready', cards: [], coverage: { slackThreadsSince: empty.window.since } });
});

it('§14.24 exposes S-3 unavailable evidence and directs a focusable review action to retry', async () => {
  const h = await harness();
  const run = await h.catchup('alex', 2);
  const card = run.cards.find((row) => row.kind === 'impact');
  expect(card).toMatchObject({
    evidenceState: 'unavailable',
    allowedActions: expect.arrayContaining([
      { action: 'confirm', enabled: false, reason: 'evidence_unavailable', options: null },
      { action: 'retry_evidence', enabled: true, reason: null, options: null },
    ]),
  });
});
