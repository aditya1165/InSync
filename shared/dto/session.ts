// Session and identity routes (PC §4.9; FR-ID-01…03; D10, UD-16).
import { z } from 'zod';
import { appModeSchema } from '../enums.ts';
import { personaIdSchema } from '../ids.ts';
import { epochSchema } from './common.ts';

export const personaSchema = z.object({ id: personaIdSchema, displayName: z.string(), role: z.string() });
export type Persona = z.infer<typeof personaSchema>;

export const loginRequestSchema = z.object({ accessCode: z.string().min(1).max(200) });

export const meSchema = z.object({
  persona: personaSchema.nullable(),
  admin: z.boolean(),
  epoch: epochSchema,
  mode: appModeSchema,
  /** Study session: the facilitator set the persona and the chip is read-only (D10). */
  studyLocked: z.boolean(),
});
export type Me = z.infer<typeof meSchema>;

export const personasResponseSchema = z.object({
  personas: z.array(personaSchema),
  /** Set in a study session: only this persona may be chosen (UD-16, enforced on the server). */
  lockedPersonaId: personaIdSchema.nullable(),
});

export const selectPersonaRequestSchema = z.object({ personaId: personaIdSchema });
