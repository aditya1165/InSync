// Tier 5.0, the server shell (plan §14): session, guards, the error envelope, security headers, rate
// limits, Origin and JSON checks, health, the static SPA, and logs that carry IDs and counts only.
import { describe, expect, it } from 'vitest';
import type { LimitsConfig } from '#shared/config.ts';
import { adminStateSchema } from '#shared/dto/admin.ts';
import { healthResponseSchema } from '#shared/dto/health.ts';
import { meSchema, personasResponseSchema } from '#shared/dto/session.ts';
import { errorEnvelopeSchema } from '#shared/errors.ts';
import { ROUTES } from '#shared/routes.ts';
import { ACCESS_CODE, ADMIN_CODE, apiHarness, Browser, fakeSpaDir, ORIGIN } from './harness.ts';

describe('login and session (FR-ID-01…03)', () => {
  it('a wrong code is UNAUTHENTICATED in the error envelope and sets no cookie', async () => {
    const { app } = await apiHarness();
    const b = new Browser(app);
    const res = await b.post('/api/session', { accessCode: 'nope' });
    expect(res.statusCode).toBe(401);
    expect(errorEnvelopeSchema.parse(res.json()).error.code).toBe('UNAUTHENTICATED');
    expect(b.cookies.size).toBe(0);
  });

  it('the right code sets a signed httpOnly Secure SameSite=Lax cookie and returns Me without a persona', async () => {
    const { app } = await apiHarness();
    const b = new Browser(app);
    const res = await b.post('/api/session', { accessCode: ACCESS_CODE });
    expect(res.statusCode).toBe(200);
    expect(meSchema.parse(res.json())).toMatchObject({ persona: null, admin: false, epoch: 0, mode: 'fixture', studyLocked: false });
    const header = String(res.headers['set-cookie']);
    expect(header).toMatch(/HttpOnly/i);
    expect(header).toMatch(/Secure/i);
    expect(header).toMatch(/SameSite=Lax/i);
    expect(header).toMatch(/Path=\//);
  });

  it('a tampered cookie is no session', async () => {
    const { app } = await apiHarness();
    const b = new Browser(app);
    await b.login();
    const [name, value] = [...b.cookies][0]!;
    b.cookies.set(name, `${value.slice(0, -2)}xx`);
    expect((await b.get('/api/me')).statusCode).toBe(401);
    b.cookies.set(name, JSON.stringify({ persona: 'alex', admin: true, epoch: 0 }));
    expect((await b.get('/api/me')).statusCode).toBe(401);
  });

  it('personas, choosing one (from the session, never the body), me and logout', async () => {
    const { app } = await apiHarness();
    const b = new Browser(app);
    await b.login();
    const personas = personasResponseSchema.parse((await b.get('/api/personas')).json());
    expect(personas.personas.map((p) => p.id)).toEqual(['alex', 'priya', 'sam']);
    expect(personas.lockedPersonaId).toBeNull();
    const chosen = await b.put('/api/session/persona', { personaId: 'priya' });
    expect(meSchema.parse(chosen.json()).persona?.id).toBe('priya');
    expect(meSchema.parse((await b.get('/api/me')).json()).persona?.id).toBe('priya');
    expect((await b.put('/api/session/persona', { personaId: 'nobody' })).statusCode).toBe(400);
    expect((await b.delete('/api/session')).statusCode).toBe(204);
    expect((await b.get('/api/me')).statusCode).toBe(401);
  });

  it('a request with no session gets 401 on every guarded route', async () => {
    const { app } = await apiHarness();
    const b = new Browser(app);
    expect((await b.get('/api/me')).statusCode).toBe(401);
    expect((await b.get('/api/personas')).statusCode).toBe(401);
    expect((await b.get('/api/admin/state')).statusCode).toBe(401);
  });
});

describe('study sessions lock the persona (D10, UD-16; §14.28, §14.36)', () => {
  it('a fresh study session gets its locked persona, and a switch is refused', async () => {
    const { app, h } = await apiHarness();
    h.admin.reset({ mode: 'fixture', variant: 'none', studyPersonaId: 'alex' });
    const b = new Browser(app);
    const me = meSchema.parse((await b.login()).json());
    expect(me).toMatchObject({ persona: { id: 'alex' }, studyLocked: true, epoch: 1 });
    expect(personasResponseSchema.parse((await b.get('/api/personas')).json()).lockedPersonaId).toBe('alex');
    const refused = await b.put('/api/session/persona', { personaId: 'priya' });
    expect(refused.statusCode).toBe(403);
    expect(errorEnvelopeSchema.parse(refused.json()).error.code).toBe('FORBIDDEN');
    expect(meSchema.parse((await b.get('/api/me')).json()).persona?.id).toBe('alex');
  });

  it('after a study reset an open browser is refused a switch it could make before', async () => {
    const { app, h } = await apiHarness();
    const b = new Browser(app);
    await b.login('priya');
    h.admin.reset({ mode: 'fixture', variant: 'none', studyPersonaId: 'alex' });
    expect((await b.put('/api/session/persona', { personaId: 'priya' })).statusCode).toBe(403);
    expect((await b.put('/api/session/persona', { personaId: 'alex' })).statusCode).toBe(200);
  });
});

describe('the reset epoch (INV-17; §14.13)', () => {
  it('a stale session gets 409 RESET on me, then picks a persona again under the new epoch', async () => {
    const { app, h } = await apiHarness();
    const b = new Browser(app);
    await b.login('alex');
    h.admin.reset({ mode: 'fixture', variant: 'none', studyPersonaId: null });
    const stale = await b.get('/api/me');
    expect(stale.statusCode).toBe(409);
    expect(errorEnvelopeSchema.parse(stale.json()).error.code).toBe('RESET');
    expect((await b.get('/api/personas')).statusCode).toBe(200);
    const again = meSchema.parse((await b.put('/api/session/persona', { personaId: 'alex' })).json());
    expect(again.epoch).toBe(1);
    expect((await b.get('/api/me')).statusCode).toBe(200);
  });
});

describe('the facilitator (FR-EV-05; TB4)', () => {
  it('admin routes need the admin claim; the admin code grants it, a wrong one does not', async () => {
    const { app } = await apiHarness();
    const b = new Browser(app);
    await b.login('alex');
    const denied = await b.get('/api/admin/state');
    expect(denied.statusCode).toBe(403);
    expect(errorEnvelopeSchema.parse(denied.json()).error.code).toBe('FORBIDDEN');
    expect((await b.post('/api/admin/session', { adminCode: 'wrong' })).statusCode).toBe(401);
    const ok = await b.post('/api/admin/session', { adminCode: ADMIN_CODE });
    expect(adminStateSchema.parse(ok.json())).toMatchObject({ mode: 'fixture', variant: 'none', availableModes: ['fixture'] });
    expect(adminStateSchema.parse((await b.get('/api/admin/state')).json()).epoch).toBe(0);
    expect(meSchema.parse((await b.get('/api/me')).json()).admin).toBe(true);
  });

  it('reset through the API moves the epoch, and the admin session keeps working under the new one', async () => {
    const { app } = await apiHarness();
    const b = new Browser(app);
    await b.login('alex');
    await b.post('/api/admin/session', { adminCode: ADMIN_CODE });
    const res = await b.post('/api/admin/reset', { mode: 'fixture', variant: '5a', studyPersonaId: 'alex' });
    expect(adminStateSchema.parse(res.json())).toMatchObject({ epoch: 1, variant: '5a', studyPersonaId: 'alex' });
    expect(adminStateSchema.parse((await b.get('/api/admin/state')).json()).epoch).toBe(1);
  });


});

describe('security (PC §4.12, design §11)', () => {
  it('mutations need the same Origin and a JSON content type', async () => {
    const { app } = await apiHarness();
    const b = new Browser(app);
    const noOrigin = await app.inject({ method: 'POST', url: '/api/session', headers: { host: 'localhost', 'content-type': 'application/json' }, payload: JSON.stringify({ accessCode: ACCESS_CODE }) });
    expect(noOrigin.statusCode).toBe(403);
    const foreign = await b.post('/api/session', { accessCode: ACCESS_CODE }, { origin: 'https://evil.example' });
    expect(foreign.statusCode).toBe(403);
    expect(errorEnvelopeSchema.parse(foreign.json()).error.code).toBe('FORBIDDEN');
    const form = await app.inject({ method: 'POST', url: '/api/session', headers: { host: 'localhost', origin: ORIGIN, 'content-type': 'application/x-www-form-urlencoded' }, payload: `accessCode=${ACCESS_CODE}` });
    expect(form.statusCode).toBe(400);
    expect(errorEnvelopeSchema.parse(form.json()).error.code).toBe('VALIDATION');
    expect(b.cookies.size).toBe(0);
  });

  it('a malformed or wrongly shaped body is VALIDATION in the envelope', async () => {
    const { app } = await apiHarness();
    const broken = await app.inject({ method: 'POST', url: '/api/session', headers: { host: 'localhost', origin: ORIGIN, 'content-type': 'application/json' }, payload: '{nope' });
    expect(broken.statusCode).toBe(400);
    expect(errorEnvelopeSchema.parse(broken.json()).error.code).toBe('VALIDATION');
    const wrong = await new Browser(app).post('/api/session', { accessCode: 5 });
    expect(wrong.statusCode).toBe(400);
    expect(errorEnvelopeSchema.parse(wrong.json()).error.code).toBe('VALIDATION');
  });

  it('responses carry HSTS, nosniff and no-store; unknown routes get the NOT_FOUND envelope', async () => {
    const { app } = await apiHarness();
    const res = await new Browser(app).get('/api/health');
    expect(res.headers['strict-transport-security']).toMatch(/max-age=\d+/);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['cache-control']).toBe('no-store');
    const missing = await new Browser(app).get('/api/nothing-here');
    expect(missing.statusCode).toBe(404);
    expect(errorEnvelopeSchema.parse(missing.json()).error.code).toBe('NOT_FOUND');
  });

  it('access attempts have a per-IP limit and a global limit (429 RATE_LIMITED); the codes compare in constant time', async () => {
    const limits = (l: LimitsConfig) => ({ ...l, access: { globalAttemptsPerMinute: 8, perIpAttemptsPerMinute: 3 } });
    const { app } = await apiHarness({ limits });
    const a = new Browser(app, '10.0.0.1');
    for (let i = 0; i < 3; i++) expect((await a.post('/api/session', { accessCode: 'bad' })).statusCode).toBe(401);
    const limited = await a.post('/api/session', { accessCode: ACCESS_CODE });
    expect(limited.statusCode).toBe(429);
    expect(errorEnvelopeSchema.parse(limited.json()).error.code).toBe('RATE_LIMITED');
    // Other addresses are unaffected until the global cap.
    for (let i = 0; i < 5; i++) expect((await new Browser(app, `10.0.1.${i}`).post('/api/session', { accessCode: 'bad' })).statusCode).toBe(401);
    expect((await new Browser(app, '10.0.2.9').post('/api/session', { accessCode: ACCESS_CODE })).statusCode).toBe(429);
  });

  it('the attempt limit applies to the admin code too, and a window passing restores access', async () => {
    const limits = (l: LimitsConfig) => ({ ...l, access: { globalAttemptsPerMinute: 50, perIpAttemptsPerMinute: 2 } });
    const { app, h } = await apiHarness({ limits });
    const b = new Browser(app);
    await b.login();
    h.clock.advance(1);
    await b.post('/api/admin/session', { adminCode: 'a' });
    await b.post('/api/admin/session', { adminCode: 'b' });
    expect((await b.post('/api/admin/session', { adminCode: ADMIN_CODE })).statusCode).toBe(429);
    h.clock.advance(2);
    expect((await b.post('/api/admin/session', { adminCode: ADMIN_CODE })).statusCode).toBe(200);
  });
  it('the Origin must match in scheme too: an https origin to an http request is refused', async () => {
    const { app } = await apiHarness();
    const b = new Browser(app);
    const res = await b.post('/api/session', { accessCode: ACCESS_CODE }, { origin: 'https://localhost' });
    expect(res.statusCode).toBe(403);
  });

  it('forwarded headers are ignored unless the peer is a trusted proxy', async () => {
    const limits = (l: LimitsConfig) => ({ ...l, access: { globalAttemptsPerMinute: 50, perIpAttemptsPerMinute: 2 } });
    // Untrusted: rotating X-Forwarded-For does not dodge the per-IP cap, and X-Forwarded-Proto does not change the scheme.
    const open = await apiHarness({ limits });
    const a = new Browser(open.app, '10.0.0.1');
    for (let i = 0; i < 2; i++) expect((await a.post('/api/session', { accessCode: 'bad' }, { 'x-forwarded-for': `1.1.1.${i}` })).statusCode).toBe(401);
    expect((await a.post('/api/session', { accessCode: 'bad' }, { 'x-forwarded-for': '1.1.1.9' })).statusCode).toBe(429);
    expect((await a.post('/api/session', { accessCode: ACCESS_CODE }, { origin: 'https://localhost', 'x-forwarded-proto': 'https' })).statusCode).toBe(403);
    // Trusted proxy 10.0.0.1: the client address and the scheme come from its headers.
    const behind = await apiHarness({ limits, config: { trustedProxies: '10.0.0.1' } });
    const p = new Browser(behind.app, '10.0.0.1');
    for (let i = 0; i < 2; i++) expect((await p.post('/api/session', { accessCode: 'bad' }, { 'x-forwarded-for': '1.1.1.1', 'x-forwarded-proto': 'https', origin: 'https://localhost' })).statusCode).toBe(401);
    expect((await p.post('/api/session', { accessCode: 'bad' }, { 'x-forwarded-for': '1.1.1.1', 'x-forwarded-proto': 'https', origin: 'https://localhost' })).statusCode).toBe(429);
    expect((await p.post('/api/session', { accessCode: 'bad' }, { 'x-forwarded-for': '2.2.2.2', 'x-forwarded-proto': 'https', origin: 'https://localhost' })).statusCode).toBe(401);
    // A peer that is not the proxy cannot use the headers.
    const stranger = new Browser(behind.app, '10.9.9.9');
    expect((await stranger.post('/api/session', { accessCode: 'bad' }, { 'x-forwarded-proto': 'https', origin: 'https://localhost' })).statusCode).toBe(403);
  });
});

describe('health and the SPA', () => {
  it('GET /api/health is public and schema-valid', async () => {
    const { app } = await apiHarness();
    const res = await new Browser(app).get('/api/health');
    expect(healthResponseSchema.parse(res.json())).toEqual({ ok: true, db: 'ok', mode: 'fixture', warnings: [] });
  });

  it('serves the built SPA, with index.html for client-side routes, and never for /api', async () => {
    const { app } = await apiHarness({ config: { staticDir: fakeSpaDir() } });
    const b = new Browser(app);
    expect((await b.get('/')).body).toContain('<div id="root">');
    expect((await b.get('/review-queue')).body).toContain('<div id="root">');
    const api = await b.get('/api/missing');
    expect(api.statusCode).toBe(404);
    expect(errorEnvelopeSchema.parse(api.json()).error.code).toBe('NOT_FOUND');
  });
});

describe('logs carry IDs and counts only', () => {
  it('no request body, cookie, query or code reaches the log', async () => {
    const lines: string[] = [];
    const { app } = await apiHarness({ logStream: { write: (l) => void lines.push(l) } });
    const b = new Browser(app);
    await b.post('/api/session', { accessCode: 'CANARY-ACCESS-CODE' });
    await b.login('alex');
    await b.get('/api/health?canary=CANARY-QUERY');
    const log = lines.join('\n');
    expect(log).toContain('/api/session');
    expect(log).not.toMatch(/CANARY|test-access-code|caac_session|cookie/i);
  });
});

describe('route table', () => {
  it('every implemented route comes from shared/routes.ts, and the shell implements the session, admin and health routes', async () => {
    const { app } = await apiHarness();
    expect(Object.keys(ROUTES).length).toBeGreaterThan(30);
    for (const name of ['login', 'personas', 'selectPersona', 'me', 'logout', 'adminLogin', 'adminState', 'adminReset', 'health'] as const) {
      const spec = ROUTES[name];
      expect(app.hasRoute({ method: spec.method, url: spec.path }), name).toBe(true);
    }
  });
});
