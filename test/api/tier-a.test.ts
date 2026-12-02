import { expect, it } from 'vitest';
import { runSnapshotSchema } from '#shared/dto/runs.ts';
import { createGoldenHarness } from '../golden/harness/index.ts';
import { ADMIN_CODE, ACCESS_CODE, Browser } from './harness.ts';

it('serves a first stage within one second and only the newest authorized catch-up can save its view', async () => {
  const h = await createGoldenHarness();
  let release: (() => void) | undefined;
  try {
    const browser = new Browser(h.app);
    await browser.post('/api/session', { accessCode: ACCESS_CODE });
    await browser.post('/api/admin/session', { adminCode: ADMIN_CODE });
    expect((await browser.get('/api/tasks')).statusCode).toBe(403);
    await browser.put('/api/session/persona', { personaId: 'alex' });
    expect((await browser.get('/api/tasks')).statusCode).toBe(200);
    expect((await browser.post('/api/catchups', { taskId: 3 })).statusCode).toBe(404);

    const barrier = h.control.barriers.pause({ port: 'github', method: 'listPullsUpdatedSince' });
    release = () => barrier.release();
    const startedAt = performance.now();
    const first = await browser.post('/api/catchups', { taskId: 1 });
    expect(first.statusCode).toBe(202);
    const id = first.json().runId;
    const progress = await browser.get(`/api/runs/${id}`);
    expect(performance.now() - startedAt).toBeLessThan(1000);
    expect(runSnapshotSchema.parse(progress.json()).stages.some((s) => s.status === 'running' || s.status === 'done')).toBe(true);
    await barrier.reached;
    const next = await browser.post('/api/catchups', { taskId: 1 });
    try {
      expect(next.statusCode).toBe(202);
      expect((await browser.get(`/api/runs/${id}`)).json().status).toBe('superseded');
      const other = new Browser(h.app);
      await other.login('priya');
      expect((await other.get(`/api/runs/${id}`)).statusCode).toBe(404);
    } finally {
      barrier.release();
    }
    await expect.poll(async () => (await browser.get('/api/catchups/latest?taskId=1')).json().runId).toBe(next.json().runId);
  } finally {
    release?.();
    await h.close();
  }
});

it('shares a run-admission limit between Catch-up and Scan and resets it after a minute', async () => {
  const h = await createGoldenHarness({
    limits: (defaults) => ({ ...defaults, access: { globalAttemptsPerMinute: 4, perIpAttemptsPerMinute: 1 } }),
  });
  try {
    const browser = new Browser(h.app);
    await browser.login('alex');
    expect((await browser.post('/api/catchups', { taskId: 1 })).statusCode).toBe(202);
    expect((await browser.post('/api/scans', {})).statusCode).toBe(429);
    h.control.clock.advance(60_001);
    expect((await browser.post('/api/scans', {})).statusCode).toBe(202);
  } finally {
    await h.close();
  }
});
