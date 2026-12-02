import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { createHostProbe } from '../../scripts/e6-host-probe.ts';

it('E-6 requires a checked volume, sets the expected cookie and persists across process recreation', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'caac-e6-'));
  const options = { dataDir, code: 'local-probe', secret: 's'.repeat(32) };
  try {
    expect(() => createHostProbe(options)).toThrow('not mounted');
    writeFileSync(join(dataDir, '.volume-marker'), '');
    const first = createHostProbe(options);
    let session = '';
    try {
      const headers = { host: 'localhost', origin: 'http://localhost' };
      const login = await first.inject({ method: 'POST', url: '/login', payload: { code: options.code }, headers });
      expect(login.statusCode).toBe(200);
      const cookie = String(login.headers['set-cookie']);
      expect(cookie).toMatch(/HttpOnly/);
      expect(cookie).toMatch(/Secure/);
      expect(cookie).toMatch(/SameSite=Lax/);
      session = cookie.split(';')[0]!;
      expect((await first.inject({ method: 'POST', url: '/counter', headers: { ...headers, cookie: session } })).json()).toEqual({ count: 1 });
    } finally {
      await first.close();
    }
    const second = createHostProbe(options);
    try {
      const read = await second.inject({ url: '/counter', headers: { cookie: session } });
      expect(read.json()).toEqual({ count: 1 });
      expect(read.headers['cache-control']).toBe('no-store');
      expect(read.headers['strict-transport-security']).toMatch(/max-age=/);
    } finally {
      await second.close();
    }
  } finally {
    rmSync(dataDir, { recursive: true, force: true });
  }
});
