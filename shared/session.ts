// Session payload and the mutation envelope (design §3, §8; plan §6 step 9).
import { z } from 'zod';
import { personaIdSchema } from './ids.ts';

/**
 * The signed httpOnly cookie {persona, admin?, epoch}. The persona always comes from here, never from
 * a request body (R2-11). `persona` is absent between the access code and the persona choice.
 */
export const sessionPayloadSchema = z.object({
  persona: personaIdSchema.optional(),
  admin: z.boolean().optional(),
  studySessionId: z.uuid().optional(),
  epoch: z.number().int().nonnegative(),
});
export type SessionPayload = z.infer<typeof sessionPayloadSchema>;

/** Every mutation of an existing row echoes the row version it was shown and the epoch it was rendered under. */
export const mutationEnvelopeSchema = z.object({
  expectedVersion: z.number().int().nonnegative(),
  epoch: z.number().int().nonnegative(),
});
export type MutationEnvelope = z.infer<typeof mutationEnvelopeSchema>;

/** Creates have no prior version; they still echo the epoch (INV-17). */
export const createEnvelopeSchema = z.object({
  epoch: z.number().int().nonnegative(),
});
export type CreateEnvelope = z.infer<typeof createEnvelopeSchema>;
