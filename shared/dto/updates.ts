// GET /api/updates: all updates in the window, unfiltered, source-linked and without the LLM (FR-CU-06).
import { z } from 'zod';
import { evidenceRefSchema } from '../evidence.ts';
import { partialReasonSchema } from '../enums.ts';
import { labelRefSchema } from '../vocabulary.ts';
import { isoDateTimeSchema } from '../ids.ts';
import { epochSchema } from './common.ts';
import { channelRefSchema } from './decisions.ts';
import { prSummarySchema } from './prs.ts';

export const updatesQuerySchema = z.object({ since: isoDateTimeSchema, until: isoDateTimeSchema.optional() });

export const updatesResponseSchema = z.object({
  window: z.object({ since: isoDateTimeSchema, until: isoDateTimeSchema }),
  prs: z.array(prSummarySchema),
  threads: z.array(
    z.object({
      channel: channelRefSchema,
      ref: evidenceRefSchema,
      url: z.url(),
      startedAt: isoDateTimeSchema,
      latestReplyAt: isoDateTimeSchema.nullable(),
      replyCount: z.number().int().nonnegative(),
    }),
  ),
  epoch: epochSchema,
  problems: z.array(z.object({ reason: partialReasonSchema, label: labelRefSchema })).optional(),
});

export type UpdatesResponse = z.infer<typeof updatesResponseSchema>;
