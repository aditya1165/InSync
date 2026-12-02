// Decision-to-PR links (SM-2; design §4 `pr_link`, §8 link review; DR4-1, DR4-6, K-5, V12, X2).
import { z } from 'zod';
import {
  linkConfidenceSchema,
  linkFlagSchema,
  linkOriginSchema,
  pairLinkSignalSchema,
  visibleLinkStateSchema,
} from '../enums.ts';
import { decisionIdSchema, prNumberSchema, rowIdSchema } from '../ids.ts';
import { labelRefSchema } from '../vocabulary.ts';
import { attributionSchema, createEnvelopeSchema, epochSchema, itemEnvelopeShape, mutationEnvelopeShape, versionSchema } from './common.ts';
import { prSummarySchema } from './prs.ts';

/** A classification chip; `neutral` beside a closed or non-main PR (DR4-6). */
export const classificationChipSchema = z.object({ label: labelRefSchema, tone: z.enum(['normal', 'neutral']) });
export type ClassificationChip = z.infer<typeof classificationChipSchema>;

/**
 * What the person is shown, echoed by Confirm link / Reject. A mismatch with the current decision
 * version, thread observation or PR observation gets 409 CHANGED (OV4-1, OV5-7, OV6-3). Null when that
 * subject was never observed, in which case evidence is unavailable and the review actions are disabled.
 */
export const linkBindingSchema = z.object({
  decisionVersionId: rowIdSchema,
  threadObservationId: rowIdSchema.nullable(),
  prObservationId: rowIdSchema.nullable(),
});

export const linkItemSchema = z.object({
  id: rowIdSchema,
  decision: z.object({ id: decisionIdSchema, title: z.string() }),
  pr: prSummarySchema,
  state: visibleLinkStateSchema,
  origin: linkOriginSchema,
  /** Shared score from pair-wide signals only (R2-15); null for a user-created link. */
  confidence: linkConfidenceSchema.nullable(),
  signals: z.array(pairLinkSignalSchema),
  rationale: z.string().nullable(),
  /** The link headline (PC §4.5 + K-5), e.g. "Possible match — not verified" + "Not a confirmed connection". */
  headline: z.array(labelRefSchema),
  /** Stacked chips in reading order: the earlier-state chip, then each warning (DR4-1, D9 item 5). */
  chips: z.array(labelRefSchema),
  flags: z.array(linkFlagSchema),
  classification: classificationChipSchema.nullable(),
  decided: attributionSchema.nullable(),
  binding: linkBindingSchema,
  version: versionSchema,
  ...itemEnvelopeShape,
});
export type LinkItem = z.infer<typeof linkItemSchema>;

export const linksResponseSchema = z.object({ links: z.array(linkItemSchema), epoch: epochSchema });

export const linkReviewRequestSchema = z.object({
  action: z.enum(['confirm', 'reject']),
  decisionVersionId: rowIdSchema,
  threadObservationId: rowIdSchema,
  prObservationId: rowIdSchema,
  ...mutationEnvelopeShape,
});
export type LinkReviewRequest = z.infer<typeof linkReviewRequestSchema>;

/** Link a different PR by hand (Should; SM-2 "marked user-created"). */
export const createLinkRequestSchema = z.object({
  decisionId: decisionIdSchema,
  prNumber: prNumberSchema,
  ...createEnvelopeSchema.shape,
});
