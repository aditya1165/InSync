// The typed review queue (design §4 "Review queue projection", R2-9, V2-A, DR3-2, D2) and impact actions (SM-4, OV6-4).
import { z } from 'zod';
import { queueItemTypeSchema, queueTabSchema, remindPresetSchema } from '../enums.ts';
import { decisionIdSchema, rowIdSchema, taskIdSchema } from '../ids.ts';
import { labelRefSchema } from '../vocabulary.ts';
import { impactCardSchema } from './cards.ts';
import { epochSchema, mutationEnvelopeShape } from './common.ts';
import { decisionListItemSchema } from './decisions.ts';
import { linkItemSchema } from './links.ts';

const typeCountsSchema = z.object({
  all: z.number().int().nonnegative(),
  impact: z.number().int().nonnegative(),
  link: z.number().int().nonnegative(),
  decision: z.number().int().nonnegative(),
});

/** Per-state counts, each with a per-type breakdown (V2-A). The nav badge equals Needs review (DR3-2). */
export const queueCountsSchema = z.object({
  needs_review: typeCountsSchema,
  remind_later: typeCountsSchema,
  resolved: typeCountsSchema,
});

/** The detail header (D2): type icon and label, title, PR-state chip, uncertainty label. */
const queueHeaderSchema = z.object({
  typeLabel: labelRefSchema,
  title: z.string(),
  prChip: labelRefSchema.nullable(),
  uncertainty: labelRefSchema.nullable(),
});

export const reviewQueueItemSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('impact'),
    tab: queueTabSchema,
    uncertain: z.boolean(),
    header: queueHeaderSchema,
    destination: z.object({ screen: z.literal('catchup'), taskId: taskIdSchema, cardId: z.string() }),
    item: impactCardSchema,
  }),
  z.object({
    type: z.literal('link'),
    tab: queueTabSchema,
    uncertain: z.boolean(),
    header: queueHeaderSchema,
    destination: z.object({ screen: z.literal('decisions'), decisionId: decisionIdSchema }),
    item: linkItemSchema,
  }),
  z.object({
    type: z.literal('decision'),
    tab: queueTabSchema,
    uncertain: z.boolean(),
    header: queueHeaderSchema,
    destination: z.object({ screen: z.literal('decisions'), decisionId: decisionIdSchema }),
    item: decisionListItemSchema,
  }),
]);
export type ReviewQueueItem = z.infer<typeof reviewQueueItemSchema>;

export const reviewQueueQuerySchema = z.object({
  tab: queueTabSchema.default('needs_review'),
  type: z.union([queueItemTypeSchema, z.literal('all')]).default('all'),
});

export const reviewQueueResponseSchema = z.object({
  counts: queueCountsSchema,
  /** Uncertain items first (FR-RV-02). */
  items: z.array(reviewQueueItemSchema),
  epoch: epochSchema,
});

export const reviewItemActionRequestSchema = z
  .object({
    action: z.enum(['confirm', 'not_relevant', 'remind_later', 'dismiss', 'reopen']),
    /** The assessment the person was shown; a mismatch with current_assessment_id gets 409 CHANGED (OV6-4). */
    assessmentId: rowIdSchema,
    remindPreset: remindPresetSchema.optional(),
    /** IANA time zone from the browser: "Tomorrow" means 09:00 there (design §9 item 7). */
    timeZone: z
      .string()
      .min(1)
      .max(64)
      .refine((tz) => {
        try {
          new Intl.DateTimeFormat('en-US', { timeZone: tz });
          return true;
        } catch {
          return false;
        }
      }, 'an IANA time zone')
      .optional(),
    ...mutationEnvelopeShape,
  })
  .refine((r) => (r.action === 'remind_later') === (r.remindPreset !== undefined), {
    message: 'remindPreset is required for remind_later, and only then',
    path: ['remindPreset'],
  })
  .refine((r) => r.remindPreset !== 'tomorrow_0900' || r.timeZone !== undefined, {
    message: 'timeZone is required for tomorrow_0900',
    path: ['timeZone'],
  });
export type ReviewItemActionRequest = z.infer<typeof reviewItemActionRequestSchema>;
