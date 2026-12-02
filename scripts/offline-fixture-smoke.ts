import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { closeSync, openSync } from 'node:fs';
import { setTimeout } from 'node:timers/promises';

const origin = 'http://127.0.0.1:8080';
const code = randomBytes(24).toString('hex');
const fixtureEnv = { ...process.env, ACCESS_CODE: code, ADMIN_CODE: randomBytes(24).toString('hex'), SESSION_SECRET: randomBytes(32).toString('hex') };
const args = ['server/main.ts'];
const refusal = spawnSync(process.execPath, args, { env: fixtureEnv, encoding: 'utf8' });
assert.notEqual(refusal.status, 0);
assert.match(refusal.stderr, /\.volume-marker/);
closeSync(openSync('/data/.volume-marker', 'wx'));

let cookies = '';
async function call(path: string, method = 'GET', data?: unknown) {
  const response = await fetch(origin + path, { method, headers: { cookie: cookies, ...(data === undefined ? {} : { origin, 'content-type': 'application/json' }) }, ...(data === undefined ? {} : { body: JSON.stringify(data) }) });
  cookies = response.headers.get('set-cookie')?.split(';', 1)[0] ?? cookies;
  assert.ok(response.ok, `${method} ${path} returned ${response.status}`);
  return response;
}

async function boot() {
  const child = spawn(process.execPath, args, { env: fixtureEnv, stdio: 'ignore' });
  for (let i = 0; i < 60; i++) {
    if (child.exitCode !== null) throw new Error('Production server exited before becoming healthy.');
    try {
      await call('/api/health');
      return child;
    } catch {
      await setTimeout(100);
    }
  }
  child.kill('SIGTERM');
  throw new Error('Production server did not become healthy.');
}

async function close(child: Awaited<ReturnType<typeof boot>>) {
  if (child.exitCode !== null) return;
  const exited = new Promise<void>((resolve) => child.once('exit', () => resolve()));
  child.kill('SIGTERM');
  await exited;
}

let child = await boot();
try {
  assert.match(await (await call('/catchup')).text(), /id="root"/);
  await call('/api/session', 'POST', { accessCode: code });
  await call('/api/session/persona', 'PUT', { personaId: 'alex' });
  const started = performance.now();
  const { runId } = await (await call('/api/catchups', 'POST', { taskId: 1 })).json() as { runId: string };
  for (let i = 0; i < 120; i++) {
    const snapshot = await (await call('/api/runs/' + runId)).json() as { status: string; cards: unknown[] };
    if (snapshot.status !== 'running') {
      assert.equal(snapshot.status, 'ready');
      assert.equal(snapshot.cards.length, 2);
      process.stdout.write(`Fixture Catch-up ready in ${Math.round(performance.now() - started)} ms (250 ms polling).\n`);
      break;
    }
    assert.ok(i < 119, 'Fixture Catch-up timed out.');
    await setTimeout(250);
  }
  await close(child);
  child = await boot();
  const saved = await (await call('/api/catchups/latest?taskId=1')).json() as { runId: string; cards: unknown[] };
  assert.equal(saved.runId, runId);
  assert.equal(saved.cards.length, 2);
  process.stdout.write('Offline fixture smoke passed. Startup guard, SPA, Catch-up and SQLite restart verified.\n');
} finally {
  await close(child);
}
