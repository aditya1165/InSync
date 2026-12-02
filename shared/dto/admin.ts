// Facilitator routes (W6; FR-EV-02…06; D10, UD-16; NFR-CO-03; A-9).
import { z } from 'zod';
import { appModeSchema, runKindSchema, runStatusSchema, variantSchema } from '../enums.ts';
import { isoDateTimeSchema, personaIdSchema, runIdSchema } from '../ids.ts';
import { epochSchema } from './common.ts';

export const adminLoginRequestSchema = z.object({ adminCode: z.string().min(1).max(200) });

export const adminStateSchema = z.object({
  mode: appModeSchema,
  variant: variantSchema,
  epoch: epochSchema,
  /** The locked study persona, or null for demo/live sessions with persona selection (D10). */
  studyPersonaId: personaIdSchema.nullable(),
  /** Modes this build can run; Increment 1 offers fixture only (A-9). */
  availableModes: z.array(appModeSchema),
  spend: z.object({ day: z.string(), settledUsd: z.number().nonnegative(), reservedUsd: z.number().nonnegative(), capUsd: z.number().nonnegative() }),
  /** Token expiry and revocation warnings (ISS-O10); IDs and dates only. */
  warnings: z.array(z.string()),
});
export type AdminState = z.infer<typeof adminStateSchema>;

/** Setting mode and variant implies a reset, in one transaction (PC §4.9, design §9 item 5). */
export const adminResetRequestSchema = z.object({
  mode: appModeSchema,
  variant: variantSchema,
  studyPersonaId: personaIdSchema.nullable(),
});

export const adminMetricsSchema = z.object({
  runs: z.array(
    z.object({
      runId: runIdSchema,
      kind: runKindSchema,
      personaId: personaIdSchema,
      taskId: z.number().int().positive().nullable(),
      status: runStatusSchema,
      startedAt: isoDateTimeSchema,
      finishedAt: isoDateTimeSchema.nullable(),
      stageTimingsMs: z.record(z.string(), z.number().nonnegative()),
      llmCalls: z.number().int().nonnegative(),
      costUsd: z.number().nonnegative(),
    }),
  ),
});
