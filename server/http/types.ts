// Types shared by the http app and its routes (kept apart from app.ts so routes never import the app).
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { Clock } from '#shared/clock.ts';
import type { LimitsConfig, RosterConfig } from '#shared/config.ts';
import type { RouteName } from '#shared/routes.ts';
import type { SessionPayload } from '#shared/session.ts';
import type { AdminCommands, HumanCommands } from '../commands/human-api.ts';
import type { Pipeline } from '../pipeline/index.ts';
import type { Queries } from '../queries/api.ts';

export interface AppConfig {
  /** From the environment, never from a file in the repo (design §11). */
  readonly accessCode: string;
  readonly adminCode: string;
  readonly cookieSecret: string;
  readonly roster: RosterConfig;
  readonly limits: LimitsConfig;
  /**
   * Which peers may set X-Forwarded-For / -Proto (Fastify's `trustProxy`: an IP, CIDR or list). Absent or
   * false trusts nobody, so `request.ip` is the socket address and the scheme is the socket's. Set it to the
   * host's proxy only (design §11).
   */
  readonly trustedProxies?: string | readonly string[];
  /** Canonical public HTTPS origin for a dedicated Railway service exposed through the public HTTP edge. */
  readonly railwayPublicOrigin?: string;
  /** The built SPA (client/dist); absent in API tests and development. */
  readonly staticDir?: string;
}

export interface AppDeps {
  /** True while the database answers; supplied by the composition root, which alone sees the store. */
  readonly dbHealthy: () => boolean;
  readonly clock: Clock;
  readonly queries: Queries;
  readonly admin: AdminCommands;
  readonly human?: HumanCommands;
  readonly pipeline?: Pipeline;
  readonly config: AppConfig;
  /** Where log lines go; defaults to stdout. Tests capture it. */
  readonly logStream?: { write(line: string): void };
}

export interface RouteContext {
  readonly request: FastifyRequest;
  readonly reply: FastifyReply;
  readonly params: unknown;
  readonly query: unknown;
  readonly body: unknown;
  /** The verified session, or null on a public route without one. */
  readonly session: SessionPayload | null;
}

export type Handler = (ctx: RouteContext) => unknown | Promise<unknown>;

export interface Registrar {
  readonly deps: AppDeps;
  define(name: RouteName, handler: Handler): void;
}

