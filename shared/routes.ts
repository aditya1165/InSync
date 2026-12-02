// Every API route: design §8 plus PC §4.9's unchanged routes, minus the NDJSON stream (D9) and
// arbitrary-event undo (D10). WP5's http layer registers exactly these; WP6's API client and its typed
// fake are generated from them; API tests iterate them. All routes are same-origin JSON under /api.
import { z } from 'zod';
import { runAcceptedSchema } from './dto/common.ts';
import { adminLoginRequestSchema, adminMetricsSchema, adminResetRequestSchema, adminStateSchema } from './dto/admin.ts';
import { assessmentDetailSchema, assessmentParamsSchema } from './dto/assessments.ts';
import {
  decisionDetailSchema,
  decisionStatusRequestSchema,
  decisionsResponseSchema,
} from './dto/decisions.ts';
import {
  evidenceParamsSchema,
  evidenceResponseSchema,
  evidenceRetryRequestSchema,
  evidenceRetryResponseSchema,
} from './dto/evidence.ts';
import { healthResponseSchema } from './dto/health.ts';
import { historyQuerySchema, historyResponseSchema, undoParamsSchema, undoRequestSchema, undoResponseSchema } from './dto/history.ts';
import { createLinkRequestSchema, linkItemSchema, linkReviewRequestSchema, linksResponseSchema } from './dto/links.ts';
import {
  createMappingRequestSchema,
  mappingItemSchema,
  mappingParamsSchema,
  mappingsResponseSchema,
  removeMappingRequestSchema,
  updateMappingRequestSchema,
  verifyMappingRequestSchema,
} from './dto/mappings.ts';
import { reviewItemActionRequestSchema, reviewQueueQuerySchema, reviewQueueResponseSchema } from './dto/queue.ts';
import {
  catchupViewSchema,
  latestCatchupQuerySchema,
  retryAssessmentRequestSchema,
  runParamsSchema,
  runSnapshotSchema,
  startCatchupRequestSchema,
  startScanRequestSchema,
} from './dto/runs.ts';
import { loginRequestSchema, meSchema, personasResponseSchema, selectPersonaRequestSchema } from './dto/session.ts';
import { studyEventRequestSchema } from './dto/study.ts';
import { tasksResponseSchema } from './dto/tasks.ts';
import { updatesQuerySchema, updatesResponseSchema } from './dto/updates.ts';
import { impactCardSchema } from './dto/cards.ts';
import { decisionIdSchema } from './ids.ts';

/**
 * Who may call a route. `session`: a valid cookie (persona not yet chosen). `persona`: a chosen persona
 * (scoping per R2-11, INV-32). `admin`: the separate admin claim (TB4).
 */
export type Guard = 'public' | 'session' | 'persona' | 'admin';

export interface RouteSpec {
  readonly method: 'GET' | 'POST' | 'PUT' | 'DELETE';
  readonly path: string;
  readonly guard: Guard;
  /** Attempt or run limits (PC §4.12, design §11). */
  readonly rateLimited: boolean;
  /** Changes state: needs a same-origin JSON request (PC §4.12) and, for app state, the epoch (INV-17). */
  readonly mutation: boolean;
  readonly params?: z.ZodType;
  readonly query?: z.ZodType;
  readonly body?: z.ZodType;
  readonly response: { readonly status: 200 | 202 | 204; readonly schema: z.ZodType | 'csv' | 'empty' };
  /** Requirement and design IDs the route serves. */
  readonly serves: readonly string[];
  /** A Should-level route (built only if time allows). */
  readonly should?: true;
}

const decisionParamsSchema = z.object({ id: decisionIdSchema });
const linkParamsSchema = z.object({ id: z.coerce.number().int().positive() });
const reviewItemParamsSchema = z.object({ id: z.coerce.number().int().positive() });

export const ROUTES = {
  // ── Session and identity (FR-ID-01…03) ──────────────────────────────────────────────────────────
  login: { method: 'POST', path: '/api/session', guard: 'public', rateLimited: true, mutation: true, body: loginRequestSchema, response: { status: 200, schema: meSchema }, serves: ['FR-ID-01'] },
  personas: { method: 'GET', path: '/api/personas', guard: 'session', rateLimited: false, mutation: false, response: { status: 200, schema: personasResponseSchema }, serves: ['FR-ID-02', 'FR-ID-03', 'UD-16'] },
  selectPersona: { method: 'PUT', path: '/api/session/persona', guard: 'session', rateLimited: false, mutation: true, body: selectPersonaRequestSchema, response: { status: 200, schema: meSchema }, serves: ['FR-ID-02', 'UD-16'] },
  me: { method: 'GET', path: '/api/me', guard: 'session', rateLimited: false, mutation: false, response: { status: 200, schema: meSchema }, serves: ['FR-ID-02'] },
  logout: { method: 'DELETE', path: '/api/session', guard: 'session', rateLimited: false, mutation: true, response: { status: 204, schema: 'empty' }, serves: ['FR-ID-01'] },

  // ── Tasks and catch-up runs (F1; design §5) ─────────────────────────────────────────────────────
  tasks: { method: 'GET', path: '/api/tasks', guard: 'persona', rateLimited: false, mutation: false, response: { status: 200, schema: tasksResponseSchema }, serves: ['FR-CU-01', 'FR-ID-04'] },
  startCatchup: { method: 'POST', path: '/api/catchups', guard: 'persona', rateLimited: true, mutation: true, body: startCatchupRequestSchema, response: { status: 202, schema: runAcceptedSchema }, serves: ['FR-CU-01', 'FR-CU-08', 'D9'] },
  latestCatchup: { method: 'GET', path: '/api/catchups/latest', guard: 'persona', rateLimited: false, mutation: false, query: latestCatchupQuerySchema, response: { status: 200, schema: catchupViewSchema }, serves: ['FR-CU-07', 'R2-8'] },
  startScan: { method: 'POST', path: '/api/scans', guard: 'persona', rateLimited: true, mutation: true, body: startScanRequestSchema, response: { status: 202, schema: runAcceptedSchema }, serves: ['UD-8', 'D7'] },
  run: { method: 'GET', path: '/api/runs/:id', guard: 'persona', rateLimited: false, mutation: false, params: runParamsSchema, response: { status: 200, schema: runSnapshotSchema }, serves: ['D9', 'NFR-PF-01'] },
  updates: { method: 'GET', path: '/api/updates', guard: 'persona', rateLimited: false, mutation: false, query: updatesQuerySchema, response: { status: 200, schema: updatesResponseSchema }, serves: ['FR-CU-06'] },
  assessment: { method: 'GET', path: '/api/assessments/:id', guard: 'persona', rateLimited: false, mutation: false, params: assessmentParamsSchema, response: { status: 200, schema: assessmentDetailSchema }, serves: ['FR-IE-01', 'FR-IE-07'] },
  retryAssessment: { method: 'POST', path: '/api/assessments/retry', guard: 'persona', rateLimited: true, mutation: true, body: retryAssessmentRequestSchema, response: { status: 202, schema: runAcceptedSchema }, serves: ['FR-IE-06', 'FR-IE-09', 'OV-8'] },

  // ── Evidence (F5; C5, C7, C9) ───────────────────────────────────────────────────────────────────
  evidence: { method: 'GET', path: '/api/evidence/:ref', guard: 'persona', rateLimited: false, mutation: false, params: evidenceParamsSchema, response: { status: 200, schema: evidenceResponseSchema }, serves: ['FR-RV-03', 'FR-IE-07', 'FR-DL-04', 'W-6'] },
  retryEvidence: { method: 'POST', path: '/api/evidence/retry', guard: 'persona', rateLimited: true, mutation: true, body: evidenceRetryRequestSchema, response: { status: 200, schema: evidenceRetryResponseSchema }, serves: ['FR-RV-06', 'UD-26'] },

  // ── Decisions and links (F4; SM-1, SM-2) ────────────────────────────────────────────────────────
  decisions: { method: 'GET', path: '/api/decisions', guard: 'persona', rateLimited: false, mutation: false, response: { status: 200, schema: decisionsResponseSchema }, serves: ['FR-DL-02', 'FR-DL-03'] },
  decision: { method: 'GET', path: '/api/decisions/:id', guard: 'persona', rateLimited: false, mutation: false, params: decisionParamsSchema, response: { status: 200, schema: decisionDetailSchema }, serves: ['FR-DL-04', 'FR-DL-13', 'DR3-6'] },
  setDecisionStatus: { method: 'POST', path: '/api/decisions/:id/status', guard: 'persona', rateLimited: false, mutation: true, params: decisionParamsSchema, body: decisionStatusRequestSchema, response: { status: 200, schema: decisionDetailSchema }, serves: ['FR-DL-10', 'SM-1', 'R2-1', 'OV-4', 'OV4-15'] },
  links: { method: 'GET', path: '/api/links', guard: 'persona', rateLimited: false, mutation: false, response: { status: 200, schema: linksResponseSchema }, serves: ['FR-DL-05', 'FR-DL-06'] },
  reviewLink: { method: 'POST', path: '/api/links/:id/review', guard: 'persona', rateLimited: false, mutation: true, params: linkParamsSchema, body: linkReviewRequestSchema, response: { status: 200, schema: linkItemSchema }, serves: ['FR-DL-09', 'SM-2', 'OV4-1', 'OV5-7', 'OV6-3'] },
  createLink: { method: 'POST', path: '/api/links', guard: 'persona', rateLimited: false, mutation: true, body: createLinkRequestSchema, response: { status: 200, schema: linkItemSchema }, serves: ['FR-DL-11'], should: true },

  // ── Review queue, history and undo (F5; SM-4; D10) ──────────────────────────────────────────────
  reviewQueue: { method: 'GET', path: '/api/review-queue', guard: 'persona', rateLimited: false, mutation: false, query: reviewQueueQuerySchema, response: { status: 200, schema: reviewQueueResponseSchema }, serves: ['FR-RV-01', 'FR-RV-02', 'FR-RV-07', 'R2-9'] },
  reviewItemAction: { method: 'POST', path: '/api/review-items/:id/actions', guard: 'persona', rateLimited: false, mutation: true, params: reviewItemParamsSchema, body: reviewItemActionRequestSchema, response: { status: 200, schema: impactCardSchema }, serves: ['FR-RV-04', 'FR-RV-05', 'FR-RV-09', 'SM-4', 'OV6-4'] },
  history: { method: 'GET', path: '/api/history', guard: 'persona', rateLimited: false, mutation: false, query: historyQuerySchema, response: { status: 200, schema: historyResponseSchema }, serves: ['FR-RV-07', 'NFR-AU-01'] },
  undo: { method: 'POST', path: '/api/entities/:type/:id/undo', guard: 'persona', rateLimited: false, mutation: true, params: undoParamsSchema, body: undoRequestSchema, response: { status: 200, schema: undoResponseSchema }, serves: ['FR-RV-05', 'NFR-AU-01', 'D10', 'V-21'] },

  // ── Mappings (F2; SM-5) ─────────────────────────────────────────────────────────────────────────
  mappings: { method: 'GET', path: '/api/mappings', guard: 'persona', rateLimited: false, mutation: false, response: { status: 200, schema: mappingsResponseSchema }, serves: ['FR-DM-01', 'FR-DM-04'] },
  createMapping: { method: 'POST', path: '/api/mappings', guard: 'persona', rateLimited: false, mutation: true, body: createMappingRequestSchema, response: { status: 200, schema: mappingItemSchema }, serves: ['FR-DM-01', 'FR-DM-02', 'FR-DM-03'] },
  updateMapping: { method: 'PUT', path: '/api/mappings/:id', guard: 'persona', rateLimited: false, mutation: true, params: mappingParamsSchema, body: updateMappingRequestSchema, response: { status: 200, schema: mappingItemSchema }, serves: ['FR-DM-06', 'UD-21'] },
  verifyMapping: { method: 'POST', path: '/api/mappings/:id/verify', guard: 'persona', rateLimited: false, mutation: true, params: mappingParamsSchema, body: verifyMappingRequestSchema, response: { status: 200, schema: mappingItemSchema }, serves: ['FR-DM-07', 'SM-5', 'V1-B'] },
  removeMapping: { method: 'DELETE', path: '/api/mappings/:id', guard: 'persona', rateLimited: false, mutation: true, params: mappingParamsSchema, body: removeMappingRequestSchema, response: { status: 200, schema: mappingItemSchema }, serves: ['FR-DM-06', 'SM-5'] },

  // ── Facilitator (W6; TB4) ───────────────────────────────────────────────────────────────────────
  adminLogin: { method: 'POST', path: '/api/admin/session', guard: 'session', rateLimited: true, mutation: true, body: adminLoginRequestSchema, response: { status: 200, schema: adminStateSchema }, serves: ['FR-EV-05'] },
  adminState: { method: 'GET', path: '/api/admin/state', guard: 'admin', rateLimited: false, mutation: false, response: { status: 200, schema: adminStateSchema }, serves: ['FR-EV-02', 'FR-EV-03'] },
  adminReset: { method: 'POST', path: '/api/admin/reset', guard: 'admin', rateLimited: false, mutation: true, body: adminResetRequestSchema, response: { status: 200, schema: adminStateSchema }, serves: ['FR-EV-02', 'FR-EV-03', 'FR-EV-04', 'C2', 'D10'] },
  adminMetrics: { method: 'GET', path: '/api/admin/metrics', guard: 'admin', rateLimited: false, mutation: false, response: { status: 200, schema: adminMetricsSchema }, serves: ['NFR-CO-03'] },
  studyLog: { method: 'GET', path: '/api/admin/study-log.csv', guard: 'admin', rateLimited: false, mutation: false, response: { status: 200, schema: 'csv' }, serves: ['FR-EV-06'], should: true },
  studyEvent: { method: 'POST', path: '/api/study-events', guard: 'persona', rateLimited: true, mutation: true, body: studyEventRequestSchema, response: { status: 204, schema: 'empty' }, serves: ['FR-EV-06', 'UD-22'], should: true },

  // ── Health ──────────────────────────────────────────────────────────────────────────────────────
  health: { method: 'GET', path: '/api/health', guard: 'public', rateLimited: false, mutation: false, response: { status: 200, schema: healthResponseSchema }, serves: ['ISS-O10'] },
} as const satisfies Record<string, RouteSpec>;

export type RouteName = keyof typeof ROUTES;
