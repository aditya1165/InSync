// The HTTP app (design §3 `http/`, §8, §11): Fastify over shared/routes.ts. This file is the shell: the
// session cookie, the guards, the attempt limits, the Origin and JSON checks on mutations, security headers,
// the error envelope, response validation, the static SPA and a request log with IDs and counts only.
// Routes register through `define()`, so every one validates its request and response with WP0's schemas.
import cookie from '@fastify/cookie';
import fastifyStatic from '@fastify/static';
import Fastify, { LogController, type FastifyInstance, type FastifyRequest } from 'fastify';
import { existsSync } from 'node:fs';
import { isIP, SocketAddress } from 'node:net';
import { z } from 'zod';
import { ROUTES, type RouteName, type RouteSpec } from '#shared/routes.ts';
import { envelope, HttpError } from './errors.ts';
import { createAttemptLimiter } from './limiter.ts';
import { readSession } from './session.ts';
import type { AppDeps, RouteContext, Registrar } from './types.ts';
import { registerAdminRoutes } from './routes/admin.ts';
import { registerEvidenceRoutes } from './routes/evidence.ts';
import { registerHealthRoute } from './routes/health.ts';
import { registerItemRoutes } from './routes/items.ts';
import { registerRunRoutes } from './routes/runs.ts';
import { registerSessionRoutes } from './routes/session.ts';

/** Routes that spend an attempt on a secret code (design §11). */
const ATTEMPT_ROUTES = new Set<RouteName>(['login', 'adminLogin']);
/** Routes a session from before a reset may still use: the picker that follows RESET, and leaving. */
const STALE_OK = new Set<RouteName>(['personas', 'selectPersona', 'logout', 'adminLogin']);

const HSTS = 'max-age=31536000; includeSubDomains';

/** Check raw occurrences because Node can discard a duplicate Host when producing request.headers. */
function singleHeader(request: FastifyRequest, name: string): string | undefined {
  const headers = request.raw.rawHeaders;
  let value: string | undefined;
  for (let i = 0; i < headers.length; i += 2) {
    if (headers[i]?.toLowerCase() !== name) continue;
    if (value !== undefined) return undefined;
    value = headers[i + 1];
  }
  return value;
}

function railwayClientIp(request: FastifyRequest): string {
  const address = singleHeader(request, 'x-real-ip');
  const family = address === undefined || address.includes('%') ? 0 : isIP(address);
  if (address === undefined || family === 0) throw new HttpError('FORBIDDEN', 'This request is missing a valid edge client address.');
  if (family === 4) return address;
  const canonical = new SocketAddress({ address, family: 'ipv6' }).address;
  return canonical.startsWith('::ffff:') ? canonical.slice(7) : canonical;
}

export function createApp(deps: AppDeps): FastifyInstance {
  const { config, queries, clock } = deps;
  let railwayOrigin: URL | null = null;
  if (config.railwayPublicOrigin !== undefined) {
    if (config.trustedProxies !== undefined) throw new Error('Unset TRUSTED_PROXIES when using Railway ingress.');
    railwayOrigin = URL.parse(config.railwayPublicOrigin);
    if (railwayOrigin?.protocol !== 'https:' || railwayOrigin.origin !== config.railwayPublicOrigin) {
      throw new Error('Set PUBLIC_ORIGIN to a canonical HTTPS origin without a trailing slash.');
    }
  }
  const app = Fastify({
    logger: deps.logStream ? { level: 'info', stream: deps.logStream } : false,
    logController: new LogController({ disableRequestLogging: true }),
    routerOptions: { maxParamLength: 2048 },
    bodyLimit: 256 * 1024,
    trustProxy: config.trustedProxies === undefined ? false : typeof config.trustedProxies === 'string' ? config.trustedProxies : [...config.trustedProxies],
  });
  app.register(cookie, { secret: config.cookieSecret });
  const caps = { global: config.limits.access.globalAttemptsPerMinute, perIp: config.limits.access.perIpAttemptsPerMinute };
  const attempts = createAttemptLimiter(clock, caps);
  const runs = createAttemptLimiter(clock, caps);
  const rateLimitIp = (request: FastifyRequest): string => railwayOrigin ? railwayClientIp(request) : request.ip;

  const nameOf = (request: FastifyRequest): RouteName | undefined => (request.routeOptions.config as { name?: RouteName }).name;

  // ── Checks before the body is read: Origin, content type, attempt limits, the guard ────────────────
  app.addHook('onRequest', async (request) => {
    const name = nameOf(request);
    if (name === undefined) return;
    const spec: RouteSpec = ROUTES[name];

    if (spec.mutation) {
      const sameOrigin = railwayOrigin
        ? singleHeader(request, 'host') === railwayOrigin.host && singleHeader(request, 'origin') === railwayOrigin.origin
        : request.headers.origin !== undefined && URL.parse(request.headers.origin)?.origin === `${request.protocol}://${request.headers.host}`;
      if (!sameOrigin) throw new HttpError('FORBIDDEN', 'This request did not come from this site.');
      if (spec.body !== undefined && !/^application\/json\s*(;|$)/i.test(request.headers['content-type'] ?? '')) {
        throw new HttpError('VALIDATION', 'Send JSON.');
      }
    }
    if (ATTEMPT_ROUTES.has(name) && !attempts.admit(rateLimitIp(request))) throw new HttpError('RATE_LIMITED', 'Too many attempts. Try again in a minute.');

    if (spec.guard === 'public') return;
    const session = readSession(request);
    if (session === null) throw new HttpError('UNAUTHENTICATED', 'Sign in first.');
    const settings = queries.getSettings();
    if (session.epoch !== settings.epoch && !STALE_OK.has(name)) throw new HttpError('RESET', 'This session was reset by the facilitator.');
    if (spec.guard === 'admin' && session.admin !== true) throw new HttpError('FORBIDDEN', 'The facilitator code is needed.');
    if (spec.guard === 'persona') {
      if (session.persona === undefined || !config.roster.personas.some((p) => p.id === session.persona)) throw new HttpError('FORBIDDEN', 'Choose a persona first.');
    }
    if (spec.rateLimited && !ATTEMPT_ROUTES.has(name) && !runs.admit(rateLimitIp(request))) {
      throw new HttpError('RATE_LIMITED', 'Too many runs. Try again in a minute.');
    }
  });

  // ── Response headers ───────────────────────────────────────────────────────────────────────────────
  app.addHook('onSend', async (request, reply) => {
    reply.header('Strict-Transport-Security', HSTS);
    reply.header('X-Content-Type-Options', 'nosniff');
    if (request.url.startsWith('/api/')) reply.header('Cache-Control', 'no-store');
  });

  // ── Log: IDs and counts only. No URL, query, header, cookie or body is ever logged ─────────────────
  app.addHook('onResponse', async (request, reply) => {
    request.log.info({ method: request.method, route: request.routeOptions.url ?? 'unmatched', status: reply.statusCode, ms: Math.round(reply.elapsedTime) }, 'request');
  });

  // ── The error envelope ─────────────────────────────────────────────────────────────────────────────
  app.setErrorHandler((error, request, reply) => {
    if (error instanceof HttpError) return reply.code(error.status).send(envelope(error.code, error.message, error.current));
    if (error instanceof z.ZodError) return reply.code(400).send(envelope('VALIDATION', 'The request is not valid.'));
    const status = (error as { statusCode?: number }).statusCode;
    if (typeof status === 'number' && status >= 400 && status < 500) return reply.code(400).send(envelope('VALIDATION', 'The request is not valid.'));
    // Only the error's class goes to the log: its message could carry request content.
    request.log.error({ error: error instanceof Error ? error.name : 'unknown' }, 'unhandled');
    return reply.code(500).send(envelope('SOURCE_UNAVAILABLE', 'Something went wrong. Try again.'));
  });

  const staticDir = config.staticDir !== undefined && existsSync(config.staticDir) ? config.staticDir : null;
  if (staticDir) app.register(fastifyStatic, { root: staticDir, wildcard: false });
  app.setNotFoundHandler((request, reply) => {
    if (staticDir && request.method === 'GET' && !request.url.startsWith('/api/')) return reply.sendFile('index.html');
    return reply.code(404).send(envelope('NOT_FOUND', 'Not found.'));
  });

  // ── Route registration: validate the request and the response with shared/routes.ts ────────────────
  const registrar: Registrar = {
    deps,
    define(name, handler) {
      const spec: RouteSpec = ROUTES[name];
      app.route({
        method: spec.method,
        url: spec.path,
        config: { name },
        handler: async (request, reply) => {
          const session = readSession(request);
          if (spec.guard !== 'public' && session?.epoch !== queries.getSettings().epoch && !STALE_OK.has(name)) {
            throw new HttpError('RESET', 'This session was reset by the facilitator.');
          }
          const ctx: RouteContext = {
            request,
            reply,
            params: spec.params ? spec.params.parse(request.params) : request.params,
            query: spec.query ? spec.query.parse(request.query) : request.query,
            body: spec.body ? spec.body.parse(request.body ?? {}) : request.body,
            session,
          };
          const result = await handler(ctx);
          reply.code(spec.response.status);
          if (spec.response.schema === 'empty') return reply.send();
          if (spec.response.schema === 'csv') return reply.type('text/csv').send(result);
          // A response that doesn't match its schema is a server bug: refuse it, with nothing of it logged.
          const parsed = spec.response.schema.safeParse(result);
          if (!parsed.success) throw new Error('response does not match its schema');
          return reply.send(parsed.data);
        },
      });
    },
  };
  registerHealthRoute(registrar);
  registerSessionRoutes(registrar);
  registerAdminRoutes(registrar);
  registerRunRoutes(registrar);
  registerEvidenceRoutes(registrar);
  registerItemRoutes(registrar);
  return app;
}

export type { AppConfig, AppDeps } from './types.ts';
