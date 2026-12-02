import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import Database from 'better-sqlite3';
import { z } from 'zod';
import { readSession, secretsEqual, writeSession } from '../server/http/session.ts';
import { assertVolumeMarker, databaseOnVolume } from '../server/store/volume.ts';

const login = z.object({ code: z.string().min(1).max(200) });
const page = `<!doctype html>
<meta charset="utf-8">
<title>CAAC host probe</title>
<main><h1>CAAC host probe</h1>
<form><label>Probe access code <input name="code" type="password" required></label><button>Sign in</button></form>
<button id="increment">Increment</button><p id="status" role="status"></p></main>
<script>
const status = document.querySelector('#status');
const headers = {'Content-Type': 'application/json'};
async function refresh() {
  const result = await fetch('/counter');
  if (!result.ok) { status.textContent = 'Sign in to view the counter'; return; }
  const { count } = await result.json();
  const text = 'Counter ' + count;
  if (status.textContent !== text) status.textContent = text;
}
document.querySelector('form').onsubmit = async (event) => {
  event.preventDefault();
  const code = event.target.elements.code;
  const result = await fetch('/login', { method: 'POST', headers, body: JSON.stringify({ code: code.value }) });
  code.value = '';
  if (result.ok) await refresh();
};
document.querySelector('#increment').onclick = async () => {
  await fetch('/counter', { method: 'POST', headers, body: '{}' });
  await refresh();
};
refresh();
setInterval(refresh, 400);
</script>`;

export function createHostProbe(options: { dataDir: string; code: string; secret: string; trustedProxies?: string[] }) {
  assertVolumeMarker(options.dataDir);
  const db = new Database(databaseOnVolume(options.dataDir, options.dataDir + '/probe.sqlite'));
  db.exec('CREATE TABLE IF NOT EXISTS counter (id INTEGER PRIMARY KEY CHECK (id = 1), count INTEGER NOT NULL); INSERT OR IGNORE INTO counter VALUES (1, 0);');
  const count = db.prepare('SELECT count FROM counter WHERE id = 1').pluck();
  const increment = db.prepare('UPDATE counter SET count = count + 1 WHERE id = 1');
  const app = Fastify({ trustProxy: options.trustedProxies ?? false, bodyLimit: 1024 });
  app.register(cookie, { secret: options.secret });
  app.addHook('onRequest', async (request, reply) => {
    reply.header('Cache-Control', 'no-store').header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    if (request.method === 'POST' && request.headers.origin !== request.protocol + '://' + request.headers.host) {
      return reply.code(403).send({ error: 'Origin must match' });
    }
    if (request.url !== '/' && request.url !== '/login' && readSession(request)?.admin !== true) {
      return reply.code(401).send({ error: 'Sign in first' });
    }
  });
  app.get('/', (_request, reply) => reply.type('text/html').send(page));
  app.post('/login', (request, reply) => {
    const body = login.safeParse(request.body);
    if (!body.success || !secretsEqual(body.data.code, options.code)) return reply.code(401).send({ error: 'Sign in first' });
    writeSession(reply, { epoch: 0, admin: true });
    return { signedIn: true };
  });
  app.get('/me', () => ({ signedIn: true }));
  app.get('/counter', () => ({ count: count.get() }));
  app.post('/counter', () => {
    increment.run();
    return { count: count.get() };
  });
  app.addHook('onClose', async () => db.close());
  return app;
}

if (import.meta.main) {
  const code = process.env['PROBE_ACCESS_CODE'];
  const secret = process.env['SESSION_SECRET'];
  if (!code || !secret || Buffer.byteLength(secret) < 32 || code === secret) throw new Error('Set distinct PROBE_ACCESS_CODE and SESSION_SECRET values, with at least 32 bytes for the signing secret.');
  const trustedProxies = process.env['TRUSTED_PROXIES']?.split(',').map((peer) => peer.trim()).filter(Boolean) ?? [];
  const app = createHostProbe({ dataDir: process.env['DATA_DIR'] ?? '/data', code, secret, trustedProxies });
  await app.listen({ host: '0.0.0.0', port: Number(process.env['PORT'] ?? '8080') });
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => void app.close());
}
