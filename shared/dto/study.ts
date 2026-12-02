// Study events (FR-EV-06, Should; C7, R2-17, UD-22). IDs only, never content.
import { z } from 'zod';
import { epochSchema } from './common.ts';

export const STUDY_EVENTS = ['expanded_full_evidence', 'opened_original', 'task_started', 'task_finished'] as const;
export const studyEventSchema = z.enum(STUDY_EVENTS);

export const studyEventRequestSchema = z.object({
  event: studyEventSchema,
  subjectIds: z.array(z.string().max(200)).max(20),
  epoch: epochSchema,
});
