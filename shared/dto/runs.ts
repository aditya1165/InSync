// Runs, polled (design §5, §8; D9): catch-up, scan and explain/retry, and the saved last view (R2-8).
import { z } from 'zod';
import {
  partialReasonSchema,
  runKindSchema,
  runStatusSchema,
  stageNameSchema,
  stageStatusSchema,
  windowKindSchema,
} from '../enums.ts';
import { componentIdSchema, isoDateTimeSchema, prNumberSchema, runIdSchema, taskIdSchema } from '../ids.ts';
import { labelRefSchema } from '../vocabulary.ts';
import { cardSchema } from './cards.ts';
import { epochSchema } from './common.ts';

export const startCatchupRequestSchema = z.object({
  taskId: taskIdSchema,
  /** A custom range start; omitted for the automatic window (window kind captured at admission, R2-7). */
  since: isoDateTimeSchema.optional(),
});

export const startScanRequestSchema = z.object({ since: isoDateTimeSchema.optional() });

/** Explain/retry one pair; updates the task's saved view only if `runId` is still its displayed run (OV-8). */
export const retryAssessmentRequestSchema = z.object({
  prNumber: prNumberSchema,
  componentId: componentIdSchema,
  taskId: taskIdSchema,
  runId: runIdSchema,
});

export const stageSchema = z.object({ name: stageNameSchema, label: labelRefSchema, status: stageStatusSchema });

export const runWindowSchema = z.object({ since: isoDateTimeSchema, until: isoDateTimeSchema, kind: windowKindSchema });

/** "Slack coverage: threads since <date> · known decision threads refreshed: N of M" (N of M only when N < M). */
export const coverageSchema = z.object({
  slackThreadsSince: isoDateTimeSchema.nullable(),
  knownThreads: z.object({ refreshed: z.number().int().nonnegative(), total: z.number().int().nonnegative() }).nullable(),
  labels: z.array(labelRefSchema),
});

/** One Partial banner listing each reason once, with one [Refresh] (DR3-3). */
export const runNoticeSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('partial'),
    reasons: z.array(partialReasonSchema),
    nextCatchupFrom: isoDateTimeSchema.nullable(),
    lines: z.array(labelRefSchema),
  }),
  z.object({ kind: z.literal('budget_paused'), label: labelRefSchema }),
  z.object({ kind: z.literal('channels_unreadable'), channels: z.array(z.string()), label: labelRefSchema }),
]);
export type RunNotice = z.infer<typeof runNoticeSchema>;

export const runSnapshotSchema = z.object({
  runId: runIdSchema,
  kind: runKindSchema,
  taskId: taskIdSchema.nullable(),
  status: runStatusSchema,
  stages: z.array(stageSchema),
  /** Cards in relevance order; an expanded card never moves (D3). Empty for a scan. */
  cards: z.array(cardSchema),
  notices: z.array(runNoticeSchema),
  window: runWindowSchema,
  coverage: coverageSchema,
  /** A scan's result: decisions found or updated (D7). */
  scan: z.object({ threadsRead: z.number().int().nonnegative(), decisionsFound: z.number().int().nonnegative() }).nullable(),
  startedAt: isoDateTimeSchema,
  finishedAt: isoDateTimeSchema.nullable(),
  epoch: epochSchema,
});
export type RunSnapshot = z.infer<typeof runSnapshotSchema>;

/** GET /api/catchups/latest?taskId=: the newest catch-up's saved view, rebuilt from IDs (R2-8, V-19). */
export const catchupViewSchema = z.object({
  taskId: taskIdSchema,
  runId: runIdSchema.nullable(),
  status: runStatusSchema.nullable(),
  cards: z.array(cardSchema),
  notices: z.array(runNoticeSchema),
  window: runWindowSchema.nullable(),
  coverage: coverageSchema.nullable(),
  updatedAt: isoDateTimeSchema.nullable(),
  epoch: epochSchema,
});
export type CatchupView = z.infer<typeof catchupViewSchema>;

export const latestCatchupQuerySchema = z.object({ taskId: z.coerce.number().int().positive() });
export const runParamsSchema = z.object({ id: runIdSchema });
