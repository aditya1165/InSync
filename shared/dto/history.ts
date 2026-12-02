// Review history and undo-latest (D10, V-21; FR-RV-05/07, NFR-AU-01).
import { z } from 'zod';
import { entityTypeSchema } from '../enums.ts';
import { isoDateTimeSchema, rowIdSchema } from '../ids.ts';
import { epochSchema, mutationEnvelopeShape, personRefSchema } from './common.ts';

export const historyQuerySchema = z
  .object({ entityType: entityTypeSchema.optional(), entityId: z.string().min(1).optional() })
  .refine((q) => (q.entityType === undefined) === (q.entityId === undefined), {
    message: 'entityType and entityId go together; omit both for your own history',
  });

export const historyEventSchema = z.object({
  id: rowIdSchema,
  at: isoDateTimeSchema,
  /** A person, or null for a system event (AI readings and observation installs are not undoable). */
  actor: personRefSchema.nullable(),
  entityType: entityTypeSchema,
  entityId: z.string(),
  action: z.string(),
  undoesEventId: rowIdSchema.nullable(),
});
export type HistoryEvent = z.infer<typeof historyEventSchema>;

export const historyResponseSchema = z.object({ events: z.array(historyEventSchema), epoch: epochSchema });

export const undoParamsSchema = z.object({ type: entityTypeSchema, id: z.string().min(1) });
export const undoRequestSchema = z.object({ ...mutationEnvelopeShape });

/**
 * Undo reverts the latest non-undone human event on the entity, as a new version (design §9 item 6).
 * If someone else's action is the latest, the server answers 409 CONFLICT showing it (D10).
 * `item` is the entity's item DTO after the undo, validated by the route's own schema.
 */
export const undoResponseSchema = z.object({
  undoneEventId: rowIdSchema,
  entityType: entityTypeSchema,
  entityId: z.string(),
  item: z.unknown(),
});
