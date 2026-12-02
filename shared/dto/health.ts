// GET /api/health (PC §4.9; ISS-O10). Warnings are shown to the admin only.
import { z } from 'zod';
import { appModeSchema } from '../enums.ts';

export const healthResponseSchema = z.object({
  ok: z.boolean(),
  db: z.enum(['ok', 'error']),
  mode: appModeSchema,
  warnings: z.array(z.string()),
});
