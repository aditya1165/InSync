// Catch-up change cards (W2; PC §4.9 Card sketch as amended by design §5, §6, §13; D3, DR3-4, DR4-6, UD-18).
import { z } from 'zod';
import {
  assessmentStatusSchema,
  cardLinkSignalSchema,
  certaintySchema,
  changeKindSchema,
  classificationSchema,
  explanationStateSchema,
  httpMethodSchema,
  impactUncertainReasonSchema,
  linkConfidenceSchema,
  linkFlagSchema,
  mappingSmStateSchema,
  nextActionSchema,
  relevanceLabelSchema,
  relevanceSignalSchema,
  reviewItemStateSchema,
  reviewOutcomeSchema,
  visibleLinkStateSchema,
} from '../enums.ts';
import { evidenceRefSchema } from '../evidence.ts';
import {
  componentIdSchema,
  decisionIdSchema,
  gitShaSchema,
  isoDateTimeSchema,
  pathTemplateSchema,
  repoPathSchema,
  rowIdSchema,
  sha256HexSchema,
  taskIdSchema,
} from '../ids.ts';
import { labelRefSchema } from '../vocabulary.ts';
import { itemEnvelopeShape, versionSchema } from './common.ts';
import { decisionStatusViewSchema } from './decisions.ts';
import { classificationChipSchema } from './links.ts';
import { prSummarySchema } from './prs.ts';

export const CARD_FLAGS = [
  'relevance_uncertain',
  'impact_uncertain',
  'dependency_not_verified',
  'evidence_unavailable',
  'updated_since_review',
] as const;
export const cardFlagSchema = z.enum(CARD_FLAGS);
export type CardFlag = z.infer<typeof cardFlagSchema>;

export const changedElementSchema = z.object({
  kind: changeKindSchema,
  old: z.string().nullable(),
  new: z.string().nullable(),
  /** "removed X, added Y (possible rename)" unless the evidence supports a rename (design §6). */
  possibleRename: z.boolean(),
  label: labelRefSchema,
  ref: evidenceRefSchema,
});
export type ChangedElement = z.infer<typeof changedElementSchema>;

/** A field-use citation: a read access on a mapped response identifier (C4, D20, INV-09). */
export const citationSchema = z.object({
  field: z.string(),
  receiver: z.string(),
  path: repoPathSchema,
  startLine: z.number().int().positive(),
  endLine: z.number().int().positive(),
  /** The component commit inspected, which may differ from the PR head (design §6, R2-2). */
  componentSha: gitShaSchema,
  blobSha: gitShaSchema,
  digest: sha256HexSchema,
  ref: evidenceRefSchema,
});
export type Citation = z.infer<typeof citationSchema>;

/** A read on another receiver, or a match only in a comment or string: "Impact uncertain" with the read shown. */
export const uncertainReadSchema = z.object({
  field: z.string(),
  receiver: z.string().nullable(),
  path: repoPathSchema,
  line: z.number().int().positive(),
  ref: evidenceRefSchema,
});
export type UncertainRead = z.infer<typeof uncertainReadSchema>;

export const cardLinkSummarySchema = z.object({
  id: rowIdSchema,
  state: visibleLinkStateSchema,
  confidence: linkConfidenceSchema.nullable(),
  /** Pair-wide signals plus this task's `cited_field_use` corroboration (UD-18); C never changes the score. */
  signals: z.array(cardLinkSignalSchema),
  headline: z.array(labelRefSchema),
  chips: z.array(labelRefSchema),
  flags: z.array(linkFlagSchema),
});

export const cardDiscussionSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('linked'),
    decision: z.object({ id: decisionIdSchema, title: z.string(), status: decisionStatusViewSchema }),
    link: cardLinkSummarySchema,
    /** "N more possible links not checked yet" (design §5 stage 6); 0 when none. */
    moreLinksNotChecked: z.number().int().nonnegative(),
  }),
  /** "No linked discussion found in scanned threads", never "no decision" (design §5 prefilter). */
  z.object({ kind: z.literal('none_found') }),
  z.object({ kind: z.literal('unavailable'), label: labelRefSchema }),
]);

export const impactCardSchema = z.object({
  kind: z.literal('impact'),
  /** Stable per persona × task × PR × component, so an expanded card never moves (D3). */
  cardId: z.string(),
  taskId: taskIdSchema,
  pr: prSummarySchema,
  component: z.object({ id: componentIdSchema, name: z.string(), status: mappingSmStateSchema }),
  endpoint: z.object({ method: httpMethodSchema, pathTemplate: pathTemplateSchema }),
  relevance: z.object({ label: relevanceLabelSchema, signals: z.array(relevanceSignalSchema), text: labelRefSchema }),
  impact: z.object({
    /** The assessment shown, echoed by review actions (OV6-4). */
    assessmentId: rowIdSchema,
    status: assessmentStatusSchema,
    classification: classificationSchema,
    classificationChip: classificationChipSchema,
    /** null: no certainty label (Non-breaking, PC §4.5; WP2's classify). */
    certainty: certaintySchema.nullable(),
    uncertainReasons: z.array(impactUncertainReasonSchema),
    changedElements: z.array(changedElementSchema),
    citations: z.array(citationSchema),
    uncertainReads: z.array(uncertainReadSchema),
    /** "Drafting explanation…" until it arrives (D3); "dropped" for DR3-4; never states PR state or classification (W5). */
    explanation: z.object({ state: explanationStateSchema, text: z.string().nullable() }),
    /** Advisory list, one line per action with a link (D1). */
    nextActions: z.array(z.object({ action: nextActionSchema, label: labelRefSchema, linkLabel: labelRefSchema, ref: evidenceRefSchema.nullable() })),
  }),
  discussion: cardDiscussionSchema,
  flags: z.array(z.object({ flag: cardFlagSchema, label: labelRefSchema })),
  review: z.object({
    itemId: rowIdSchema,
    state: reviewItemStateSchema,
    outcome: reviewOutcomeSchema.nullable(),
    snoozeUntil: isoDateTimeSchema.nullable(),
    updatedSinceReview: z.boolean(),
    version: versionSchema,
  }),
  ...itemEnvelopeShape,
});
export type ImpactCard = z.infer<typeof impactCardSchema>;

/** "Limited task context: this task has no mapped components. [Add a mapping] [See all updates]" (§13.3). */
export const limitedTaskContextCardSchema = z.object({
  kind: z.literal('limited_task_context'),
  cardId: z.string(),
  taskId: taskIdSchema,
  message: labelRefSchema,
  ...itemEnvelopeShape,
});
export type LimitedTaskContextCard = z.infer<typeof limitedTaskContextCardSchema>;

export const cardSchema = z.discriminatedUnion('kind', [impactCardSchema, limitedTaskContextCardSchema]);
export type Card = z.infer<typeof cardSchema>;
