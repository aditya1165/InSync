import { describe, expect, it } from 'vitest';
import { createApplication } from '../../server/main.ts';
import { ACCESS_CODE, ADMIN_CODE, Browser } from './harness.ts';

const PUBLIC_ORIGIN = 'https://caac.example';
const edgeHeaders = { host: 'caac.example', origin: PUBLIC_ORIGIN, 'x-real-ip': '192.0.2.1' };
const http = { accessCode: ACCESS_CODE, adminCode: ADMIN_CODE, cookieSecret: 'x'.repeat(40), railwayPublicOrigin: PUBLIC_ORIGIN };

function railwayApp() {
  return createApplication({
    databaseFile: ':memory:', latency: false, http,
    limits: (defaults) => ({ ...defaults, access: { globalAttemptsPerMinute: 5, perIpAttemptsPerMinute: 2 } }),
  }).app;
}

describe('Railway public ingress (E-6)', () => {
  it('refuses an invalid public origin or conflicting proxy trust at startup', () => {
    for (const railwayPublicOrigin of ['', 'http://caac.example', `${PUBLIC_ORIGIN}/`, `${PUBLIC_ORIGIN}/extra`, 'https://user@caac.example']) {
      expect(() => createApplication({ databaseFile: ':memory:', http: { ...http, railwayPublicOrigin } })).toThrow(/canonical HTTPS origin/);
    }
    expect(() => createApplication({ databaseFile: ':memory:', http: { ...http, trustedProxies: '10.0.0.1' } })).toThrow(/Unset TRUSTED_PROXIES/);
  });

  it('requires exact, single Host and Origin values and one valid edge IP for sign-in', async () => {
    const app = railwayApp();
    try {
      const { origin, 'x-real-ip': ip, ...withoutOriginOrIp } = edgeHeaders;
      const signIn = (headers: Record<string, string | string[]>) => app.inject({
        method: 'POST', url: '/api/session',
        headers: { ...headers, 'x-forwarded-host': edgeHeaders.host, 'x-forwarded-proto': 'http' },
        payload: { accessCode: ACCESS_CODE },
      });
      for (const headers of [
        { ...withoutOriginOrIp, 'x-real-ip': ip },
        { ...edgeHeaders, origin: 'null' },
        { ...edgeHeaders, origin: 'http://caac.example' },
        { ...edgeHeaders, origin: `${origin}/extra` },
        { ...edgeHeaders, origin: [origin, 'https://foreign.example'] },
        { ...edgeHeaders, host: 'foreign.example' },
        { ...edgeHeaders, host: [edgeHeaders.host, 'foreign.example'] },
        { ...withoutOriginOrIp, origin, 'x-forwarded-for': ip },
        { ...edgeHeaders, 'x-real-ip': '192.0.2.1, 192.0.2.2' },
        { ...edgeHeaders, 'x-real-ip': [ip, ip] },
        { ...edgeHeaders, 'x-real-ip': 'fe80::1%scope' },
      ]) {
        expect((await signIn(headers)).statusCode).toBe(403);
      }
      const signedIn = await signIn(edgeHeaders);
      expect(signedIn.statusCode).toBe(200);
      expect(signedIn.cookies[0]).toMatchObject({ secure: true, httpOnly: true, sameSite: 'Lax' });
      expect((await app.inject('/api/health')).statusCode).toBe(200);
    } finally {
      await app.close();
    }
  });

  it('shares the sign-in cap across normalization, proxy peers and facilitator access', async () => {
    const app = railwayApp();
    try {
      const first = new Browser(app, '10.0.0.1');
      expect((await first.post('/api/session', { accessCode: ACCESS_CODE }, edgeHeaders)).statusCode).toBe(200);
      expect((await first.post('/api/admin/session', { adminCode: ADMIN_CODE }, { ...edgeHeaders, 'x-real-ip': '::ffff:c000:201' })).statusCode).toBe(200);

      const second = new Browser(app, '10.0.0.2');
      const tryCode = (ip: string) => second.post('/api/session', { accessCode: 'incorrect' }, {
        ...edgeHeaders, 'x-real-ip': ip, 'x-forwarded-for': '203.0.113.1', forwarded: 'for=203.0.113.2',
      });
      expect((await tryCode('192.0.2.1')).statusCode).toBe(429);
      expect((await tryCode('2001:db8::1')).statusCode).toBe(401);
      expect((await tryCode('2001:db8::1')).statusCode).toBe(401);
      expect((await tryCode('2001:0db8:0000:0000:0000:0000:0000:0001')).statusCode).toBe(429);
      expect((await tryCode('198.51.100.1')).statusCode).toBe(401);
      expect((await tryCode('198.51.100.2')).statusCode).toBe(429);
    } finally {
      await app.close();
    }
  });

  it('keys authenticated run admission on the edge address independently of sign-in', async () => {
    const app = railwayApp();
    try {
      const browser = new Browser(app);
      expect((await browser.post('/api/session', { accessCode: ACCESS_CODE }, edgeHeaders)).statusCode).toBe(200);
      expect((await browser.request('PUT', '/api/session/persona', { personaId: 'alex' }, edgeHeaders)).statusCode).toBe(200);
      const { 'x-real-ip': _, ...withoutIp } = edgeHeaders;
      expect((await browser.post('/api/catchups', { taskId: 1 }, withoutIp)).statusCode).toBe(403);
      expect((await browser.post('/api/catchups', { taskId: 1 }, edgeHeaders)).statusCode).toBe(202);
      expect((await browser.post('/api/scans', {}, edgeHeaders)).statusCode).toBe(202);
      expect((await browser.post('/api/scans', {}, { ...edgeHeaders, 'x-forwarded-for': '203.0.113.1' })).statusCode).toBe(429);
      expect((await browser.post('/api/scans', {}, { ...edgeHeaders, 'x-real-ip': '192.0.2.2' })).statusCode).toBe(202);
    } finally {
      await app.close();
    }
  });
});
