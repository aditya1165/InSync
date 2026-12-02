// GET /api/tasks: the persona's assigned issues with linked components (FR-CU-01, FR-ID-04).
import { z } from 'zod';
import { mappingSmStateSchema } from '../enums.ts';
import { componentIdSchema, isoDateTimeSchema, taskIdSchema } from '../ids.ts';
import { epochSchema } from './common.ts';

export const taskSchema = z.object({
  id: taskIdSchema,
  title: z.string(),
  url: z.url(),
  components: z.array(z.object({ id: componentIdSchema, name: z.string(), status: mappingSmStateSchema })),
  /** The persisted first-run window start (V-17); null before the first run. */
  windowStart: isoDateTimeSchema.nullable(),
  lastCatchupAt: isoDateTimeSchema.nullable(),
});
export type Task = z.infer<typeof taskSchema>;

export const tasksResponseSchema = z.object({
  tasks: z.array(taskSchema),
  repo: z.object({ owner: z.string(), name: z.string() }),
  epoch: epochSchema,
});
