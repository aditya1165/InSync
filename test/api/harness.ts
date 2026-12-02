// API test harness: the real http app on WP4's store, driven with fastify.inject (plan §2.1, §14).
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { rosterConfigSchema, type LimitsConfig } from '#shared/config.ts';
import type { FastifyInstance } from 'fastify';
import { createApp, type AppConfig } from '../../server/http/app.ts';
import { createAdminCommands } from '../../server/commands/human-api.ts';
import { harness as commandsHarness } from '../commands/harness.ts';

export const ACCESS_CODE = 'test-access-code';
export const ADMIN_CODE = 'test-admin-code';
export const ORIGIN = 'http://localhost';

export type ApiHarness = Awaited<ReturnType<typeof apiHarness>>;

export async function apiHarness(opts: { limits?: (l: LimitsConfig) => LimitsConfig; config?: Partial<AppConfig>; logStream?: { write(line: string): void } } = {}) {
  const h = commandsHarness(opts.limits ? { limits: opts.limits } : {});
  const roster = rosterConfigSchema.parse(JSON.parse(JSON.stringify(h.env.roster)));
  const config: AppConfig = {
    accessCode: ACCESS_CODE,
    adminCode: ADMIN_CODE,
    cookieSecret: 'x'.repeat(40),
    roster,
    limits: h.env.limits,
    ...opts.config,
  };
  const app: FastifyInstance = createApp({
    dbHealthy: () => h.store.db.prepare('SELECT 1').pluck().get() === 1,
    clock: h.clock,
    queries: h.queries,
    admin: createAdminCommands(h.store, h.clock),
    config,
    ...(opts.logStream ? { logStream: opts.logStream } : {}),
  });
  await app.ready();
  return { h, app, config, close: () => app.close() };
}

/** A tiny cookie jar for one browser. */
export class Browser {
  cookies = new Map<string, string>();
  readonly app: FastifyInstance;
  readonly ip: string;
  constructor(app: FastifyInstance, ip = '10.0.0.1') {
    this.app = app;
    this.ip = ip;
  }

  async request(method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, body?: unknown, headers: Record<string, string> = {}) {
    const res = await this.app.inject({
      method,
      url,
      remoteAddress: this.ip,
      headers: {
        host: 'localhost',
        ...(method === 'GET' ? {} : { origin: ORIGIN }),
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        cookie: [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; '),
        ...headers,
      },
      ...(body === undefined ? {} : { payload: JSON.stringify(body) }),
    });
    for (const c of res.cookies) {
      if (c.value === '') this.cookies.delete(c.name);
      else this.cookies.set(c.name, c.value);
    }
    return res;
  }
  get = (url: string) => this.request('GET', url);
  post = (url: string, body?: unknown, headers?: Record<string, string>) => this.request('POST', url, body ?? {}, headers);
  put = (url: string, body?: unknown) => this.request('PUT', url, body ?? {});
  delete = (url: string) => this.request('DELETE', url);

  async login(personaId?: string) {
    const res = await this.post('/api/session', { accessCode: ACCESS_CODE });
    if (personaId) await this.put('/api/session/persona', { personaId });
    return res;
  }
}

/** A directory with a one-page SPA build, for the static-file tests. */
export function fakeSpaDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'caac-spa-'));
  writeFileSync(join(dir, 'index.html'), '<!doctype html><title>CAAC</title><div id="root"></div>');
  return dir;
}
