import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { fixtureTime, fixtureTs } from '#shared/fixtures/time.ts';
import { Browser } from '../../api/harness.ts';
import { prByKey, threadByKey } from '../../../scripts/fixture-tools.ts';
import { threadSubject } from '../../../server/rules/subjects.ts';
import { createGoldenHarness, DEFAULT_RESET_AT, type GoldenHarness, type HarnessOptions } from '../harness/index.ts';

const opened: GoldenHarness[] = [];
const temporary: string[] = [];
const time = (minutes: number) => fixtureTime(DEFAULT_RESET_AT, minutes);
const day = 24 * 60;
const post = (
  h: GoldenHarness, offsetMinutes: number, seq: number, text = 'A discussion about GET /users/{id}',
  threadRoot: { offsetMinutes: number; seq: number } | null = null, channelId = threadByKey(h.scenario, 'T1').channelId,
) => {
  const id = { offsetMinutes, seq };
  h.control.timeline.postMessage({ channelId, id, user: 'U90', text, threadRoot });
  return threadSubject(channelId, fixtureTs(DEFAULT_RESET_AT, id));
};

async function harness(options?: HarnessOptions) {
  const h = await createGoldenHarness(options);
  opened.push(h);
  return h;
}

function databaseFile() {
  const dir = mkdtempSync(join(tmpdir(), 'caac-window-'));
  temporary.push(dir);
  return join(dir, 'state.sqlite');
}

const seen = (h: GoldenHarness, subject: ReturnType<typeof threadSubject>) => h.queries.getCurrentObservation(subject);
const cursor = (h: GoldenHarness) => h.queries.getCursor('alex', 1);
const partial = (run: Awaited<ReturnType<GoldenHarness['catchup']>>) => run.notices.find((notice) => notice.kind === 'partial');
const timeout = { port: 'slack', kind: 'transient', code: 'fixture_timeout' } as const;
const capped: HarnessOptions['limits'] = (limits) => ({ ...limits, slack: { ...limits.slack, historyPageSize: 3, pageCapPerRun: 2 } });

afterEach(async () => {
  while (opened.length) await opened.pop()!.close();
  for (const dir of temporary.splice(0)) rmSync(dir, { recursive: true, force: true });
});

it('§14.6 and §14.20 persist the initial window through a history failure and recover the missed thread', async () => {
  const h = await harness();
  const missed = post(h, -5, 50);
  h.control.faults.inject({ port: 'slack', method: 'readHistory', channelId: threadByKey(h.scenario, 'T1').channelId }, timeout, 1);
  const first = await h.catchup('alex', 1);
  expect(first.status).toBe('partial');
  expect(partial(first)).toMatchObject({ reasons: ['slack_unreachable'], nextCatchupFrom: time(-14 * day) });
  expect(cursor(h)).toMatchObject({ windowStart: time(-14 * day), lastCatchupAt: null });
  expect(seen(h, missed)).toBeNull();
  expect(h.queries.getCatchupView('alex', 1, h.control.clock.now()).notices).toEqual(first.notices);
  h.control.clock.set(time(60));
  const next = await h.catchup('alex', 1);
  expect(next.window.since).toBe(first.window.since);
  expect(next.status).toBe('ready');
  expect(seen(h, missed)).not.toBeNull();
  expect(cursor(h)?.lastCatchupAt).toBe(time(60));
});

it('§14.8 finds a recent reply on an older root but respects the lookback', async () => {
  const h = await harness();
  const old = { offsetMinutes: -20 * day, seq: 50 };
  const ancient = { offsetMinutes: -45 * day, seq: 51 };
  const found = post(h, old.offsetMinutes, old.seq);
  const skipped = post(h, ancient.offsetMinutes, ancient.seq);
  post(h, -19 * day, 50, 'Unrelated reply before the window', old);
  post(h, -3, 50, 'Recent reply', old);
  post(h, -2, 51, 'Recent reply', ancient);
  expect((await h.catchup('alex', 1)).status).toBe('ready');
  expect(seen(h, found)?.messageDigests).toEqual({
    [fixtureTs(DEFAULT_RESET_AT, old)]: expect.any(String),
    [fixtureTs(DEFAULT_RESET_AT, { offsetMinutes: -3, seq: 50 })]: expect.any(String),
  });
  expect(seen(h, skipped)).toBeNull();
});

it('keeps a later Scan observation when an overlapping Catch-up has an earlier fixed bound', async () => {
  const h = await harness();
  const root = { offsetMinutes: -5, seq: 90 };
  const subject = post(h, root.offsetMinutes, root.seq, 'Synthetic window overlap');
  const reply = { offsetMinutes: 2, seq: 90 };
  h.llm.script({ task: 'extract_decisions', match: (input) => JSON.stringify(input).includes('Synthetic window overlap'), output: { candidates: [] } });
  const barrier = h.control.barriers.pause({ port: 'github', method: 'getPull' });
  const catchup = await h.startCatchup('alex', 1);
  await barrier.reached;
  try {
    post(h, reply.offsetMinutes, reply.seq, 'Reply after the Catch-up bound', root);
    h.control.clock.set(time(5));
    await h.scan('priya');
    const broader = seen(h, subject);
    expect(broader?.messageDigests?.[fixtureTs(DEFAULT_RESET_AT, reply)]).toEqual(expect.any(String));
    barrier.release();
    expect(partial(await catchup.finished())?.reasons).toContain('newer_results_arrived');
    expect(seen(h, subject)).toEqual(broader);
  } finally {
    barrier.release();
  }
});

it('§14.32 and §14.45 resume inside a dense slice, restarting from since after a process restart', async () => {
  const h = await harness({ limits: capped, databaseFile: databaseFile() });
  function seedDenseHistory() {
    const subject = post(h, -2 * day, 50, 'Unthreaded proposal about GET /users/{id}');
    for (let i = 0; i < 6; i++) post(h, -2 * day + i + 1, 60 + i);
    return subject;
  }
  const oldest = seedDenseHistory();
  const first = await h.catchup('alex', 1);
  expect(first.status).toBe('partial');
  expect(partial(first)?.reasons).toContain('slack_history_too_long');
  expect(seen(h, oldest)).toBeNull();
  expect(cursor(h)?.lastCatchupAt).toBeNull();
  await h.restart();
  seedDenseHistory();
  for (let attempt = 1; attempt <= 5; attempt++) {
    h.control.clock.set(time(attempt));
    h.control.counters.reset();
    const run = await h.catchup('alex', 1);
    expect(h.control.counters.count('slack', 'readHistory')).toBeLessThanOrEqual(2);
    if (attempt === 1) {
      expect(run.status).toBe('partial');
      expect(seen(h, oldest)).toBeNull();
    }
    if (run.status === 'ready') break;
  }
  expect(seen(h, oldest)).not.toBeNull();
  expect(cursor(h)?.lastCatchupAt).toBe(time(1));
});

it('§14.33 a later custom range cannot move the automatic cursor or erase intervening activity', async () => {
  const h = await harness();
  expect((await h.catchup('alex', 1, { since: time(-10) })).status).toBe('ready');
  expect(cursor(h)).toMatchObject({ windowStart: time(-14 * day), lastCatchupAt: null });
  expect((await h.catchup('alex', 1)).status).toBe('ready');
  const tuesday = post(h, day, 51);
  h.control.clock.set(time(4 * day + 1));
  const custom = await h.catchup('alex', 1, { since: time(4 * day) });
  expect(custom.window.kind).toBe('custom');
  expect(custom.status).toBe('ready');
  expect(cursor(h)?.windowStart).toBe(time(0));
  expect(seen(h, tuesday)).toBeNull();
  const barrier = h.control.barriers.pause({ port: 'slack', method: 'readHistory' });
  const newer = await h.startCatchup('alex', 1, { since: time(3 * day) });
  await barrier.reached;
  const automatic = await h.startCatchup('alex', 1);
  barrier.release();
  expect((await newer.finished()).status).toBe('superseded');
  expect((await automatic.finished()).status).toBe('ready');
  expect(seen(h, tuesday)).not.toBeNull();
});

it('§14.34 saves distinct empty and Partial task views across restart, independently of Scan', async () => {
  const h = await harness({ databaseFile: databaseFile() });
  const barrier = h.control.barriers.pause({ port: 'slack', method: 'readHistory' });
  const superseded = await h.startCatchup('alex', 1, { since: time(-120) });
  await barrier.reached;
  const second = await h.startCatchup('alex', 1, { since: time(-1) });
  const third = await h.startCatchup('alex', 2, { since: time(-2 * day) });
  h.control.faults.inject({ port: 'github', method: 'listPullsUpdatedSince' }, { port: 'github', kind: 'transient', code: 'fixture_timeout' }, 1);
  barrier.release();
  const results = await Promise.all([superseded.finished(), second.finished(), third.finished()]);
  expect(results[0]?.status).toBe('superseded');
  expect(results.slice(1).map((run) => run.status).sort()).toEqual(['partial', 'ready']);
  const read = () => [1, 2].map((task) => h.queries.getCatchupView('alex', task, h.control.clock.now()));
  const saved = read();
  expect(saved.map((view) => view.runId)).toEqual([second.runId, third.runId]);
  expect(saved[0]?.cards).toEqual([]);
  await h.scan('alex');
  await h.restart();
  const recovered = read();
  expect(recovered.map(({ runId, window, status, coverage, notices, cards }) => ({ runId, window, status, coverage, notices, ids: cards.map((card) => card.cardId) }))).toEqual(
    saved.map(({ runId, window, status, coverage, notices, cards }) => ({ runId, window, status, coverage, notices, ids: cards.map((card) => card.cardId) })),
  );
});

it('§14.59 uses the first continuation bound and finds the intervening reply on the next automatic catch-up', async () => {
  const h = await harness({
    limits: (limits) => ({ ...limits, slack: { ...limits.slack, historyPageSize: 10, pageCapPerRun: 2 } }),
  });
  const root = { offsetMinutes: -20 * day, seq: 50 };
  const old = post(h, root.offsetMinutes, root.seq);
  const laterChannel = threadByKey(h.scenario, 'T4b').channelId;
  for (let i = 0; i < 11; i++) post(h, -2 * day + i, 60 + i, undefined, null, laterChannel);

  const first = await h.catchup('alex', 1);
  expect(first.status).toBe('partial');
  expect(seen(h, old)).toBeNull();
  h.control.clock.set(time(2));
  post(h, 1, 50, 'The intervening reply', root);
  let status = first.status;
  for (let attempt = 0; attempt < 6 && status === 'partial'; attempt++) status = (await h.catchup('alex', 1)).status;
  expect(status).toBe('ready');
  expect(cursor(h)?.lastCatchupAt).toBe(first.window.until);
  expect(seen(h, old)).toBeNull();
  await h.catchup('alex', 1);
  expect(seen(h, old)).not.toBeNull();
});

it('§14.60 discards a continuation when the task gains a component', async () => {
  const h = await harness({ limits: capped });
  for (let i = 0; i < 6; i++) post(h, -2 * day + i, 60 + i);
  expect((await h.catchup('alex', 1)).status).toBe('partial');
  const added = post(h, -1, 51, 'New component discussion');
  const mapping = h.human.createMapping(h.ctx('alex'), {
    name: 'New component', paths: ['frontend/src/example.ts'], taskIds: [1],
    endpoints: [{ method: 'GET', pathTemplate: '/example', responseIdentifiers: ['data'] }],
  });
  expect(mapping.ok).toBe(true);
  expect((await h.catchup('alex', 1)).status).toBe('partial');
  expect(seen(h, added)).not.toBeNull();
});

it('§14.61 and §14.74 a known-only failure is counted and rotates without making the window Partial', async () => {
  const h = await harness({ limits: (limits) => ({ ...limits, slack: { ...limits.slack, knownThreadBudget: 1 } }) });
  await h.scan('alex');
  await h.catchup('alex', 1);
  const known = h.queries.getKnownDecisionThreads();
  expect(known.length).toBeGreaterThan(1);
  const failing = known[0]!;
  h.control.faults.inject({ port: 'slack', method: 'readThread', channelId: failing.channelId, rootTs: failing.rootTs }, timeout, null);
  h.control.clock.set(time(day));
  const run = await h.catchup('alex', 1);
  expect(run.status).toBe('ready');
  expect(run.coverage.knownThreads).toEqual({ refreshed: 0, total: known.length });
  expect(h.queries.getDecisionDetail('alex', failing.decisionId, time(day))?.evidenceState).toBe('unavailable');
  h.control.clock.set(time(day + 1));
  const rotated = await h.catchup('alex', 1);
  expect(rotated.coverage.knownThreads).toEqual({ refreshed: 1, total: known.length });
  post(h, day + 2, 61);
  const { channelId } = threadByKey(h.scenario, 'T1');
  const rootTs = fixtureTs(DEFAULT_RESET_AT, { offsetMinutes: day + 2, seq: 61 });
  h.control.faults.inject({ port: 'slack', method: 'readThread', channelId, rootTs }, timeout, 1);
  h.control.clock.set(time(day + 3));
  expect(partial(await h.catchup('alex', 1))?.reasons).toContain('slack_unreachable');
});

it('§14.75 a candidate PR referencing a deleted thread is Ready, while loss of access stays Partial', async () => {
  const h = await harness();
  const channelId = threadByKey(h.scenario, 'T2').channelId;
  const id = { offsetMinutes: -5, seq: 50 };
  const subject = post(h, id.offsetMinutes, id.seq);
  const rootTs = fixtureTs(DEFAULT_RESET_AT, id);
  h.control.timeline.deleteMessage({ channelId, id });
  const number = prByKey(h.scenario, 'B').number;
  h.control.timeline.editPrBody({ number, body: `Reference https://caac-fixture.slack.com/archives/${channelId}/p${rootTs.replace('.', '')}` });
  const custom = { since: time(-day) };
  for (let i = 0; i < 2; i++) expect((await h.catchup('alex', 1, custom)).status).toBe('ready');
  expect(seen(h, subject)?.deletedAt).not.toBeNull();
  const other = post(h, -45 * day, 52);
  const otherTs = fixtureTs(DEFAULT_RESET_AT, { offsetMinutes: -45 * day, seq: 52 });
  h.control.timeline.editPrBody({ number, body: `Reference https://caac-fixture.slack.com/archives/${channelId}/p${otherTs.replace('.', '')}` });
  h.control.faults.inject({ port: 'slack', method: 'readThread', channelId, rootTs: otherTs }, { port: 'slack', kind: 'channel_or_access', code: 'not_in_channel' }, null);
  expect((await h.catchup('alex', 1, custom)).status).toBe('partial');
  expect(seen(h, other)).toBeNull();
});

it('§14.85 an interrupted custom range retains its selected start on retry and rejects reversed dates', async () => {
  const h = await harness({ limits: capped, databaseFile: databaseFile() });
  for (let i = 0; i < 6; i++) post(h, -20 + i, 60 + i);
  const friday = time(-30);
  const first = await h.catchup('alex', 1, { since: friday });
  expect(first.status).toBe('partial');
  await h.restart();
  const browser = new Browser(h.app);
  await browser.login('alex');
  expect((await browser.get(`/api/runs/${first.runId}`)).statusCode).toBe(404);
  const retry = await h.catchup('alex', 1, { since: first.window.since });
  expect(retry.window).toEqual(first.window);
  expect(cursor(h)?.lastCatchupAt).toBeNull();
  expect((await browser.post('/api/catchups', { taskId: 1, since: time(1) })).statusCode).toBe(400);
});

it('§14.46 eleven known threads rotate through a budget of ten and an older cited edit is visible', async () => {
  const h = await harness();
  const channelId = threadByKey(h.scenario, 'T1').channelId;
  const ids = Array.from({ length: 10 }, (_, i) => ({ offsetMinutes: -day, seq: 50 + i }));
  for (const id of ids) {
    post(h, id.offsetMinutes, id.seq, `Rotation test proposal ${id.seq}`);
    post(h, -day + 1, id.seq, `Rotation test cited reply ${id.seq}`, id);
  }
  h.llm.script({
    task: 'extract_decisions',
    match: (input) => JSON.stringify(input).includes('Rotation test proposal'),
    output: {
      candidates: [{
        summary: 'Review a proposed change', status: 'unresolved', proposal_msg_id: 'm1',
        agreement_msg_ids: [], change_msg_ids: ['m2'], mentioned_identifiers: [],
      }],
    },
  });
  // Seeded DEC-1 plus ten synthetic decisions, excluding the other base scenario threads.
  await h.scan('alex', { since: time(-day) });
  const known = h.queries.getKnownDecisionThreads();
  expect(known).toHaveLength(11);
  const custom = { since: time(1) };
  h.control.clock.set(time(60));
  h.control.timeline.editMessage({ channelId, id: { offsetMinutes: -day + 1, seq: 59 }, text: 'Edited cited reply' });
  expect((await h.catchup('alex', 1, custom)).coverage.knownThreads).toEqual({ refreshed: 10, total: 11 });
  h.control.clock.set(time(120));
  await h.catchup('alex', 1, custom);
  expect(h.queries.getKnownDecisionThreads().every((thread) => thread.lastAttemptAt! >= time(60))).toBe(true);
  const decision = known.find((thread) => thread.rootTs === fixtureTs(DEFAULT_RESET_AT, ids[9]!));
  expect(h.queries.getDecisionDetail('alex', decision!.decisionId, time(120))?.status.flags).toContain('changed_since_analysis');
});

it('keeps the history bookmark when GitHub fails in the same capped run', async () => {
  const h = await harness({ limits: capped });
  const last = post(h, -2 * day, 50);
  for (let i = 1; i <= 6; i++) post(h, -2 * day + i, 60 + i);
  h.control.faults.inject({ port: 'github', method: 'listPullsUpdatedSince' }, { port: 'github', kind: 'transient', code: 'fixture_timeout' }, 1);
  const first = await h.catchup('alex', 1);
  expect(partial(first)?.reasons).toEqual(expect.arrayContaining(['github_unreachable', 'slack_history_too_long']));
  expect(seen(h, last)).toBeNull();
  await h.catchup('alex', 1);
  expect(seen(h, last)).not.toBeNull();
});

it('keeps subsequent Slack replies out of the historical All updates window', async () => {
  const h = await harness();
  const old = { offsetMinutes: -day, seq: 50 };
  const active = { offsetMinutes: -day, seq: 51 };
  post(h, old.offsetMinutes, old.seq);
  post(h, active.offsetMinutes, active.seq);
  post(h, -5, 50, 'Reply inside the window', active);
  post(h, 2, 50, 'Reply after the window', old);
  post(h, 2, 51, 'Later reply to an active thread', active);
  h.control.clock.set(time(3));
  const browser = new Browser(h.app);
  await browser.login('alex');
  const response = await browser.get(`/api/updates?since=${encodeURIComponent(time(-10))}&until=${encodeURIComponent(time(1))}`);
  expect(response.statusCode).toBe(200);
  expect(response.json().threads.map((thread: { ref: { rootTs: string } }) => thread.ref.rootTs)).toEqual([fixtureTs(DEFAULT_RESET_AT, active)]);
  expect(h.llm.calls()).toEqual([]);
});

it('resumes an automatic Scan from its original since even after the clock moves', async () => {
  const h = await harness({ limits: capped });
  const last = post(h, -2 * day, 50);
  for (let i = 1; i <= 6; i++) post(h, -2 * day + i, 60 + i);
  const first = await h.scan('alex');
  expect(first.status).toBe('partial');
  expect(seen(h, last)).toBeNull();
  h.control.clock.set(time(1));
  const retry = await h.scan('alex');
  expect(retry.window).toMatchObject({ since: first.window.since, until: time(1), kind: 'automatic' });
  expect(seen(h, last)).not.toBeNull();
});

it('Scan omits replies posted after its fixed upper bound from extraction', async () => {
  const h = await harness();
  const root = { offsetMinutes: -5, seq: 50 };
  const subject = post(h, root.offsetMinutes, root.seq, 'A proposal inside the window');
  const lateRoot = { offsetMinutes: -day, seq: 52 };
  const lateOnly = post(h, lateRoot.offsetMinutes, lateRoot.seq, 'A quiet old thread');
  const firstChannel = threadByKey(h.scenario, 'T1').channelId;
  const barrier = h.control.barriers.pause({ port: 'slack', method: 'readHistory', channelId: firstChannel });
  const run = await h.startScan('alex', { since: time(-10) });
  try {
    await barrier.reached;
    h.control.clock.set(time(2));
    post(h, 1, 50, 'Reply after admission', root);
    post(h, 1, 52, 'Only reply after admission', lateRoot);
  } finally {
    barrier.release();
  }
  expect((await run.finished()).status).toBe('ready');
  expect(seen(h, subject)?.messageDigests).toEqual({ [fixtureTs(DEFAULT_RESET_AT, root)]: expect.any(String) });
  expect(seen(h, lateOnly)).toBeNull();
  const inputs = JSON.stringify(h.llm.calls().map(({ input }) => input));
  expect(inputs).toContain('A proposal inside the window');
  expect(inputs).not.toContain('Reply after admission');
  expect(inputs).not.toContain('A quiet old thread');
});
