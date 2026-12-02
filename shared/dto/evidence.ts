// Evidence routes (design §8; C5, C7, C9, W2, W-6, X9; FR-RV-03/06).
import { z } from 'zod';
import { digestStatusSchema, evidenceStateSchema, itemTypeSchema } from '../enums.ts';
import { evidenceRefSchema, excerptSchema } from '../evidence.ts';
import { epochSchema } from './common.ts';

export const evidenceParamsSchema = z.object({ ref: z.string().min(1).max(2048) });

/**
 * GET /api/evidence/:ref re-fetches a subject whose last-known availability is older than the TTL and
 * records the outcome, so it never returns `expired` (W-6). A source Slack reports deleted returns
 * `deleted: true` and no excerpt (X9).
 */
export const evidenceResponseSchema = z.object({
  ref: evidenceRefSchema,
  availability: z.enum(['available', 'unavailable']),
  deleted: z.boolean(),
  digestStatus: digestStatusSchema,
  excerpt: excerptSchema.nullable(),
  openOriginal: z.object({ url: z.url(), needsAccess: z.literal(true) }).nullable(),
});
export type EvidenceResponse = z.infer<typeof evidenceResponseSchema>;

export const itemRefSchema = z.object({ type: itemTypeSchema, id: z.string().min(1) });
export type ItemRef = z.infer<typeof itemRefSchema>;

/** Re-fetch an item's evidence; never runs inference (design §8). */
export const evidenceRetryRequestSchema = z.object({ itemRef: itemRefSchema, epoch: epochSchema });

/** The item's new evidence state; `item` is its refreshed item DTO (validated by the item's own schema). */
export const evidenceRetryResponseSchema = z.object({ evidenceState: evidenceStateSchema, item: z.unknown(), epoch: epochSchema });
