// Building blocks shared by every DTO file.
import { z } from 'zod';
import {
  disabledReasonSchema,
  evidenceStateSchema,
  humanStatusSchema,
  itemActionSchema,
  remindPresetSchema,
} from '../enums.ts';
import { isoDateTimeSchema, personaIdSchema } from '../ids.ts';
import { createEnvelopeSchema, mutationEnvelopeSchema } from '../session.ts';

export { createEnvelopeSchema, mutationEnvelopeSchema };

export const epochSchema = z.number().int().nonnegative();
export const versionSchema = z.number().int().nonnegative();

/** A person as shown in the UI: a roster persona (name from config/roster.json). */
export const personRefSchema = z.object({ personaId: personaIdSchema, displayName: z.string() });
export type PersonRef = z.infer<typeof personRefSchema>;

/** Who did something, and when (attribution is visible to everyone, W3). */
export const attributionSchema = z.object({ by: personRefSchema, at: isoDateTimeSchema });
export type Attribution = z.infer<typeof attributionSchema>;

/**
 * One entry of a server-sent `allowedActions[]` (C10). An action the item offers but that is disabled
 * still appears, with its reason, so the client can render it focusable with `aria-disabled` and the
 * visible reason (DR3-8, DR4-3). Buttons come only from this list.
 */
export const actionStateSchema = z.object({
  action: itemActionSchema,
  enabled: z.boolean(),
  reason: disabledReasonSchema.nullable(),
  /** Choices for `set_status` (SM-1, OV6-9) and `remind_later` (FR-RV-09). */
  options: z.union([z.array(humanStatusSchema), z.array(remindPresetSchema)]).nullable(),
});
export type ActionState = z.infer<typeof actionStateSchema>;

/** The three fields every item DTO carries (design §8; §14.15). */
export const itemEnvelopeShape = {
  allowedActions: z.array(actionStateSchema),
  evidenceState: evidenceStateSchema,
  epoch: epochSchema,
} as const;

/** Spread into a request schema: `expectedVersion` and `epoch` (design §8). */
export const mutationEnvelopeShape = mutationEnvelopeSchema.shape;

export const runAcceptedSchema = z.object({ runId: z.uuid() });
export type RunAccepted = z.infer<typeof runAcceptedSchema>;

export const emptySchema = z.object({}).strict();
