import { afterEach, expect, it } from 'vitest';
import { impactCardSchema } from '#shared/dto/cards.ts';
import { createGoldenHarness, type GoldenHarness } from '../golden/harness/index.ts';
import { ADMIN_CODE, Browser } from './harness.ts';

const opened: GoldenHarness[] = [];
async function setup() {
  const h = await createGoldenHarness();
  opened.push(h);
  const alex = new Browser(h.app, '10.0.0.1');
  const priya = new Browser(h.app, '10.0.0.2');
  await alex.login('alex');
  await priya.login('priya');
  return { h, alex, priya };
}
afterEach(async () => {
  while (opened.length) await opened.pop()!.close();
});

it('§14.14 and §14.36 protect personal review actions and history, then confirm with zero source calls', async () => {
  const { h, alex, priya } = await setup();
  const card = (await h.catchup('alex', 1)).cards.find((item) => item.kind === 'impact');
  if (!card) throw new Error('Missing fixture card');
  const id = card.review.itemId;
  const review = { expectedVersion: card.review.version, epoch: h.epoch(), action: 'confirm', assessmentId: card.impact.assessmentId };
  const path = '/api/review-items/' + id + '/actions';
  const history = '/api/history?entityType=review_item&entityId=' + id;
  expect((await priya.get('/api/assessments/' + card.impact.assessmentId)).statusCode).toBe(404);
  expect((await priya.get(history)).statusCode).toBe(404);
  expect((await priya.post(path, review)).statusCode).toBe(404);
  expect((await priya.post('/api/entities/review_item/' + id + '/undo', review)).statusCode).toBe(404);
  h.control.counters.reset();
  const result = await alex.post(path, review);
  expect(result.statusCode).toBe(200);
  expect(impactCardSchema.parse(result.json()).review).toMatchObject({ state: 'resolved', outcome: 'confirmed' });
  expect(h.control.counters.count('slack')).toBe(0);
  expect(h.control.counters.count('github')).toBe(0);
  expect(h.control.counters.count('llm')).toBe(0);
  expect((await alex.get(history)).json().events.filter((event: { action: string }) => event.action === 'confirm')).toHaveLength(1);
});

it('serves mapping CRUD with authoritative actions and restricts reports to facilitator sessions', async () => {
  const { h, alex, priya } = await setup();
  const before = await alex.get('/api/mappings');
  expect(before.statusCode).toBe(200);
  expect(before.json().mappings.length).toBeGreaterThan(0);
  const fields = {
    name: 'Review profile test example', taskIds: [1],
    paths: ['frontend/src/components/ProfileSettings.tsx'],
    endpoints: [{ method: 'GET', pathTemplate: '/users/{id}', responseIdentifiers: ['profile'] }],
    epoch: h.epoch(),
  };
  const response = await alex.post('/api/mappings', fields);
  expect(response.statusCode).toBe(200);
  const created = response.json();
  const path = '/api/mappings/' + created.id;
  const updated = await alex.put(path, { ...fields, expectedVersion: created.version, name: 'Renamed mapping' });
  expect(updated.statusCode).toBe(200);
  expect(updated.json()).toMatchObject({ name: 'Renamed mapping', allowedActions: expect.any(Array) });
  const removed = await alex.request('DELETE', path, { epoch: h.epoch(), expectedVersion: updated.json().version });
  expect(removed.statusCode).toBe(200);
  expect(removed.json()).toMatchObject({ status: 'removed' });
  expect((await priya.get('/api/admin/metrics')).statusCode).toBe(403);
  await alex.post('/api/admin/session', { adminCode: ADMIN_CODE });
  const run = await h.catchup('alex', 1);
  const metrics = await alex.get('/api/admin/metrics');
  expect(metrics.statusCode).toBe(200);
  expect(metrics.json().runs).toContainEqual(expect.objectContaining({ runId: run.runId, kind: 'catchup', status: 'ready' }));
});

it('rejects a manual link to an unobserved PR and offers a fresh study session only the locked persona', async () => {
  const { h, alex, priya } = await setup();
  expect((await alex.post('/api/links', { decisionId: 'DEC-1', prNumber: 999999, epoch: h.epoch() })).statusCode).toBe(404);
  await alex.post('/api/admin/session', { adminCode: ADMIN_CODE });
  const reset = await alex.post('/api/admin/reset', { mode: 'fixture', variant: '5b', studyPersonaId: 'alex' });
  expect(reset.statusCode).toBe(200);
  expect((await priya.get('/api/me')).statusCode).toBe(409);
  expect((await priya.put('/api/session/persona', { personaId: 'priya' })).statusCode).toBe(403);
  const fresh = new Browser(h.app, '10.0.0.3');
  expect((await fresh.login()).json()).toMatchObject({ persona: { id: 'alex' }, studyLocked: true });
});
