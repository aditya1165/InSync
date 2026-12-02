// GET /api/assessments/:id: impact detail (PC §4.9; FR-IE-01…08).
import { z } from 'zod';
import { rowIdSchema } from '../ids.ts';
import { impactCardSchema } from './cards.ts';

export const assessmentParamsSchema = z.object({ id: z.coerce.number().int().positive() });

/** The same impact block the card carries, for one assessment the persona may see. */
export const assessmentDetailSchema = z.object({
  assessmentId: rowIdSchema,
  pr: impactCardSchema.shape.pr,
  component: impactCardSchema.shape.component,
  endpoint: impactCardSchema.shape.endpoint,
  impact: impactCardSchema.shape.impact,
});
