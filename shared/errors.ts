// Error envelope and codes: PC §4.9 plus RESET and CHANGED (design §8).
import { z } from 'zod';

export const ERROR_CODES = [
  'UNAUTHENTICATED',
  'FORBIDDEN',
  'VALIDATION',
  'NOT_FOUND',
  'CONFLICT',
  'RATE_LIMITED',
  'BUDGET_EXHAUSTED',
  'EVIDENCE_UNAVAILABLE',
  'SOURCE_UNAVAILABLE',
  'RESET',
  'CHANGED',
] as const;
export const errorCodeSchema = z.enum(ERROR_CODES);
export type ErrorCode = z.infer<typeof errorCodeSchema>;

/** HTTP status for each code. RESET, CHANGED, CONFLICT and EVIDENCE_UNAVAILABLE are all 409 (design §8, PC §4.11). */
export const ERROR_HTTP_STATUS = {
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  VALIDATION: 400,
  NOT_FOUND: 404,
  CONFLICT: 409,
  RATE_LIMITED: 429,
  BUDGET_EXHAUSTED: 503,
  EVIDENCE_UNAVAILABLE: 409,
  SOURCE_UNAVAILABLE: 503,
  RESET: 409,
  CHANGED: 409,
} as const satisfies Record<ErrorCode, number>;

/**
 * `current` on a 409 CONFLICT: who made the later change, when, and the item as it is now
 * ("Alex changed this at 14:02. Reloaded.", design §13.3). On 409 CHANGED it carries the current item.
 */
export const errorCurrentSchema = z.object({
  version: z.number().int().nonnegative().nullable(),
  changedBy: z.object({ personaId: z.string(), displayName: z.string() }).nullable(),
  changedAt: z.iso.datetime().nullable(),
  item: z.unknown(),
});
export type ErrorCurrent = z.infer<typeof errorCurrentSchema>;

export const errorEnvelopeSchema = z.object({
  error: z.object({
    code: errorCodeSchema,
    message: z.string(),
    current: errorCurrentSchema.optional(),
  }),
});
export type ErrorEnvelope = z.infer<typeof errorEnvelopeSchema>;
