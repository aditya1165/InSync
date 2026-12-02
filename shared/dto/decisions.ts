// Decisions (SM-1; design §4 `decision` / `decision_version`, §8 status route; DR3-1, DR3-5, DR3-6,
// DR4-2, W4, X6, X9, OV6-9).
import { z } from 'zod';
import {
  aiStatusSchema,
  decisionFlagSchema,
  decisionSmStateSchema,
  evidenceRoleSchema,
  humanStatusSchema,
  messageTagSchema,
} from '../enums.ts';
import { evidenceRefSchema } from '../evidence.ts';
import { decisionIdSchema, isoDateTimeSchema, rowIdSchema, runIdSchema, slackChannelIdSchema, slackTsSchema } from '../ids.ts';
import { labelRefSchema } from '../vocabulary.ts';
import { attributionSchema, epochSchema, itemEnvelopeShape, mutationEnvelopeShape, versionSchema } from './common.ts';
import { linkItemSchema } from './links.ts';

export const channelRefSchema = z.object({ id: slackChannelIdSchema, name: z.string() });

/**
 * The same state on every surface: the Status cell, the Catch-up discussion row, the link headline and
 * the queue item (§14.61, V4). `chips` stack in reading order: the human status chip, then the amber
 * "Changed since …" chip (DR3-1).
 */
export const decisionStatusViewSchema = z.object({
  sm: decisionSmStateSchema,
  aiStatus: aiStatusSchema,
  flags: z.array(decisionFlagSchema),
  chips: z.array(labelRefSchema),
});
export type DecisionStatusView = z.infer<typeof decisionStatusViewSchema>;

export const decisionListItemSchema = z.object({
  id: decisionIdSchema,
  /** The current version's summary; clamped to 2 lines in the list (D11). */
  title: z.string(),
  channel: channelRefSchema,
  rootTs: slackTsSchema,
  threadUrl: z.url(),
  status: decisionStatusViewSchema,
  linkedPrs: z.array(z.object({ linkId: z.number().int().positive(), number: z.number().int().positive(), chips: z.array(labelRefSchema) })),
  version: versionSchema,
  ...itemEnvelopeShape,
});
export type DecisionListItem = z.infer<typeof decisionListItemSchema>;

export const decisionsResponseSchema = z.object({
  decisions: z.array(decisionListItemSchema),
  /** Whitelisted channels, for the empty-state copy (§13.3). */
  channels: z.array(channelRefSchema),
  lastScan: z.object({ runId: runIdSchema, finishedAt: isoDateTimeSchema }).nullable(),
  epoch: epochSchema,
});

/** A labelled reading section (DR3-6): "✓ Confirmed reading", "Marked unresolved by …", "? New AI reading · not verified". */
export const readingSchema = z.object({
  versionId: rowIdSchema,
  heading: labelRefSchema,
  /** Attribution line under the heading, e.g. "Confirmed by <name> · <date>". */
  byline: labelRefSchema.nullable(),
  summary: z.string(),
  aiStatus: aiStatusSchema,
  aiLabel: labelRefSchema,
  humanStatus: humanStatusSchema.nullable(),
  attribution: attributionSchema.nullable(),
  supersededBy: decisionIdSchema.nullable(),
});
export type Reading = z.infer<typeof readingSchema>;

export const threadMessageSchema = z.object({
  ts: slackTsSchema,
  ref: evidenceRefSchema,
  author: z.object({ personaId: z.string().nullable(), displayName: z.string() }),
  role: evidenceRoleSchema.nullable(),
  /** "New since confirmed" / "New since reviewed" (DR3-6, X6). */
  tags: z.array(messageTagSchema),
  changedSinceAnalysis: z.boolean(),
  /** A single deleted reply keeps its slot with "Deleted in Slack" (DR4-2, X9). */
  deleted: z.boolean(),
});

export const decisionDetailSchema = z.object({
  id: decisionIdSchema,
  title: z.string(),
  channel: channelRefSchema,
  rootTs: slackTsSchema,
  threadUrl: z.url(),
  thread: z.object({
    /** Excerpts come from GET /api/evidence/:ref for this slack_thread ref. */
    ref: evidenceRefSchema,
    /** Slack reports the whole thread deleted: the quoted messages are replaced by DR4-2's notice. */
    deleted: z.boolean(),
    /** "You weren't in this thread" when false (FR-DL-13). */
    viewerInThread: z.boolean(),
    messages: z.array(threadMessageSchema),
  }),
  readings: z.object({
    /** The version a human status binds to, when the current reading is materially newer. */
    earlier: readingSchema.nullable(),
    current: readingSchema,
    /** "The thread changed after <name> confirmed it. …" or "… reviewed it. …" (§13.3, W4). */
    notice: labelRefSchema.nullable(),
  }),
  /**
   * What Set status binds to, echoed in the request: the version and thread observation shown (R2-1,
   * OV-4). A decision always has a thread observation, because every decision_version is read from one.
   * Options come from the `set_status` entry of allowedActions. Null when Set status isn't offered.
   */
  setStatus: z
    .object({
      versionId: rowIdSchema,
      observationId: rowIdSchema,
      heading: labelRefSchema,
      /** The current superseding decision, echoed when reaffirming Superseded (UD-28); null otherwise. */
      supersededBy: decisionIdSchema.nullable(),
    })
    .nullable(),
  links: z.array(linkItemSchema),
  status: decisionStatusViewSchema,
  version: versionSchema,
  ...itemEnvelopeShape,
});
export type DecisionDetail = z.infer<typeof decisionDetailSchema>;

export const decisionStatusRequestSchema = z
  .object({
    versionId: rowIdSchema,
    observationId: rowIdSchema,
    status: humanStatusSchema,
    supersededBy: decisionIdSchema.optional(),
    ...mutationEnvelopeShape,
  })
  .refine((r) => (r.status === 'superseded') === (r.supersededBy !== undefined), {
    message: 'supersededBy is required when status is superseded, and only then (SM-1, OV4-15)',
    path: ['supersededBy'],
  });
export type DecisionStatusRequest = z.infer<typeof decisionStatusRequestSchema>;
