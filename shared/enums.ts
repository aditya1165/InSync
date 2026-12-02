// Every state and closed vocabulary named in design §4–§9 and RA §4 (SM-1…SM-6).
// Each list is the single definition: the zod enum, the TypeScript type and the SQL CHECK constraints in
// server/store/migrations/001_init.sql use the same values (a schema test compares them).
import { z } from 'zod';

const zEnum = <const T extends readonly [string, ...string[]]>(values: T) => z.enum(values);

// ── Identity, modes, study ────────────────────────────────────────────────────────────────────────
export const APP_MODES = ['fixture', 'live'] as const;
export const appModeSchema = zEnum(APP_MODES);
export type AppMode = z.infer<typeof appModeSchema>;

export const VARIANTS = ['none', '5a', '5b'] as const;
export const variantSchema = zEnum(VARIANTS);
export type Variant = z.infer<typeof variantSchema>;

/** The actor recorded on an audit row: a persona ID, or the system (AI re-reads, observation installs). */
export const SYSTEM_ACTOR = 'system' as const;

// ── Source subjects and evidence ──────────────────────────────────────────────────────────────────
export const SUBJECT_KINDS = ['slack_thread', 'pr', 'component'] as const;
export const subjectKindSchema = zEnum(SUBJECT_KINDS);
export type SubjectKind = z.infer<typeof subjectKindSchema>;

/** Output of the one availability function (design §9 item 9, W2). Deleted sources don't count (X9). */
export const AVAILABILITY = ['available', 'unavailable', 'expired'] as const;
export const availabilitySchema = zEnum(AVAILABILITY);
export type Availability = z.infer<typeof availabilitySchema>;

/** `evidenceState` on every item DTO (design §8): availability plus the digest comparison. */
export const EVIDENCE_STATES = ['available', 'changed', 'unavailable', 'expired'] as const;
export const evidenceStateSchema = zEnum(EVIDENCE_STATES);
export type EvidenceState = z.infer<typeof evidenceStateSchema>;

/** `GET /api/evidence/:ref` re-fetches, so it never returns `expired` (W-6). */
export const DIGEST_STATUSES = ['same', 'changed', 'unavailable'] as const;
export const digestStatusSchema = zEnum(DIGEST_STATUSES);
export type DigestStatus = z.infer<typeof digestStatusSchema>;

export const EVIDENCE_ROLES = ['proposal', 'agreement', 'reaction', 'change'] as const;
export const evidenceRoleSchema = zEnum(EVIDENCE_ROLES);
export type EvidenceRole = z.infer<typeof evidenceRoleSchema>;

// ── GitHub ────────────────────────────────────────────────────────────────────────────────────────
export const PR_STATES = ['open', 'draft', 'merged', 'closed'] as const;
export const prStateSchema = zEnum(PR_STATES);
export type PrState = z.infer<typeof prStateSchema>;

/** Read-time PR-state labels (design §6, UD-27, X8). */
export const PR_STATE_LABELS = ['may_affect_open', 'affects_main_merged', 'closed_not_merged', 'merged_not_main'] as const;
export const prStateLabelSchema = zEnum(PR_STATE_LABELS);
export type PrStateLabel = z.infer<typeof prStateLabelSchema>;

// ── Mappings (SM-5) ───────────────────────────────────────────────────────────────────────────────
/** Stored `component.mapping_status`. Outdated is `not_verified` with an `outdated_reason`. */
export const MAPPING_STATUSES = ['not_verified', 'verified'] as const;
export const mappingStatusSchema = zEnum(MAPPING_STATUSES);
export type MappingStatus = z.infer<typeof mappingStatusSchema>;

/** SM-5 states as displayed and used by the transition table. */
export const MAPPING_SM_STATES = ['not_verified', 'verified', 'outdated', 'removed'] as const;
export const mappingSmStateSchema = zEnum(MAPPING_SM_STATES);
export type MappingSmState = z.infer<typeof mappingSmStateSchema>;

export const HTTP_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const;
export const httpMethodSchema = zEnum(HTTP_METHODS);
export type HttpMethod = z.infer<typeof httpMethodSchema>;

// ── Relevance, impact and assessments (PC §4.5 as amended by design §6; SM-3) ────────────────────
export const RELEVANCE_LABELS = ['high', 'medium', 'relevance_uncertain', 'excluded'] as const;
export const relevanceLabelSchema = zEnum(RELEVANCE_LABELS);
export type RelevanceLabel = z.infer<typeof relevanceLabelSchema>;

export const RELEVANCE_SIGNALS = ['contract_change', 'endpoint_ref', 'component_ref', 'field_overlap'] as const;
export const relevanceSignalSchema = zEnum(RELEVANCE_SIGNALS);
export type RelevanceSignal = z.infer<typeof relevanceSignalSchema>;

export const CLASSIFICATIONS = ['breaking', 'potentially_breaking', 'non_breaking', 'unknown'] as const;
export const classificationSchema = zEnum(CLASSIFICATIONS);
export type Classification = z.infer<typeof classificationSchema>;

export const CERTAINTIES = ['cited', 'impact_uncertain'] as const;
export const certaintySchema = zEnum(CERTAINTIES);
export type Certainty = z.infer<typeof certaintySchema>;

/** Why a card says "Impact uncertain" (design §5 stage 3, §6, §10). */
export const IMPACT_UNCERTAIN_REASONS = [
  'patch_missing',
  'patch_truncated',
  'patch_not_applicable',
  'patch_diff_disagree',
  'external_ref',
  'contract_unparsable',
  'no_verifiable_change',
  'uncited_read',
  'no_reference_found',
  'explanation_invalid',
  'budget_paused',
] as const;
export const impactUncertainReasonSchema = zEnum(IMPACT_UNCERTAIN_REASONS);
export type ImpactUncertainReason = z.infer<typeof impactUncertainReasonSchema>;

/** `type_changed` and `became_optional` (a required response field turned optional) were added at the owner's 2026-12-01 decision: they are cited like a removed field and classify as Potentially breaking. */
export const CHANGE_KINDS = ['removed_field', 'renamed_field', 'added_field', 'path_changed', 'method_changed', 'type_changed', 'became_optional'] as const;
export const changeKindSchema = zEnum(CHANGE_KINDS);
export type ChangeKind = z.infer<typeof changeKindSchema>;

/** Stored `assessment.status`. */
export const ASSESSMENT_STATUSES = ['ready', 'failed', 'outdated'] as const;
export const assessmentStatusSchema = zEnum(ASSESSMENT_STATUSES);
export type AssessmentStatus = z.infer<typeof assessmentStatusSchema>;

/** SM-3 states; `analyzing` exists only inside a run. */
export const ASSESSMENT_SM_STATES = ['analyzing', 'ready', 'failed', 'outdated'] as const;
export const assessmentSmStateSchema = zEnum(ASSESSMENT_SM_STATES);
export type AssessmentSmState = z.infer<typeof assessmentSmStateSchema>;

export const NEXT_ACTIONS = ['update_api_mapping', 'check_response_fields', 'run_integration_check', 'review_pr'] as const;
export const nextActionSchema = zEnum(NEXT_ACTIONS);
export type NextAction = z.infer<typeof nextActionSchema>;

/** The card's explanation slot (design §5 stage 5, §13.1 D3, DR3-4). */
export const EXPLANATION_STATES = ['drafting', 'ready', 'dropped', 'failed', 'budget_paused'] as const;
export const explanationStateSchema = zEnum(EXPLANATION_STATES);
export type ExplanationState = z.infer<typeof explanationStateSchema>;

// ── Decisions (SM-1) ──────────────────────────────────────────────────────────────────────────────
/** The AI's reading of a thread. Never "confirmed" (INV-02, D11). */
export const AI_STATUSES = ['proposal', 'unresolved', 'likely_agreed', 'not_a_decision'] as const;
export const aiStatusSchema = zEnum(AI_STATUSES);
export type AiStatus = z.infer<typeof aiStatusSchema>;

/** A person's status, bound to one decision version (`human_version_id`). */
export const HUMAN_STATUSES = ['confirmed', 'unresolved', 'not_a_decision', 'superseded'] as const;
export const humanStatusSchema = zEnum(HUMAN_STATUSES);
export type HumanStatus = z.infer<typeof humanStatusSchema>;

/** SM-1 states. `candidate` = no human status on the version shown (incl. a materially newer one, OV6-9). */
export const DECISION_SM_STATES = ['candidate', 'confirmed', 'unresolved', 'not_a_decision', 'superseded'] as const;
export const decisionSmStateSchema = zEnum(DECISION_SM_STATES);
export type DecisionSmState = z.infer<typeof decisionSmStateSchema>;

/** Derived decision flags (design §4 `decision` notes; DR3-1; W4). */
export const DECISION_FLAGS = ['changed_since_confirmed', 'changed_since_reviewed', 'changed_since_analysis'] as const;
export const decisionFlagSchema = zEnum(DECISION_FLAGS);
export type DecisionFlag = z.infer<typeof decisionFlagSchema>;

/** Tag on a quoted message in a changed reading (DR3-6, X6). */
export const MESSAGE_TAGS = ['new_since_confirmed', 'new_since_reviewed'] as const;
export const messageTagSchema = zEnum(MESSAGE_TAGS);
export type MessageTag = z.infer<typeof messageTagSchema>;

/** `person_reaffirm`: a person re-confirms (Confirmed) or reaffirms another status on the evidence shown (V3, UD-28). */
export const VERSION_CREATORS = ['ai_reread', 'person_reaffirm'] as const;
export const versionCreatorSchema = zEnum(VERSION_CREATORS);
export type VersionCreator = z.infer<typeof versionCreatorSchema>;

// ── Links (SM-2) ──────────────────────────────────────────────────────────────────────────────────
/** Stored `pr_link.state`. `not_suggested` is hidden from the queue, lists, counts and SM-2's visible transitions (K3). */
export const LINK_STATES = ['suggested', 'confirmed', 'rejected', 'stale', 'not_suggested'] as const;
export const linkStateSchema = zEnum(LINK_STATES);
export type LinkState = z.infer<typeof linkStateSchema>;

export const VISIBLE_LINK_STATES = ['suggested', 'confirmed', 'rejected', 'stale'] as const satisfies readonly LinkState[];
export const visibleLinkStateSchema = zEnum(VISIBLE_LINK_STATES);
export type VisibleLinkState = z.infer<typeof visibleLinkStateSchema>;

export const LINK_ORIGINS = ['ai', 'user'] as const;
export const linkOriginSchema = zEnum(LINK_ORIGINS);
export type LinkOrigin = z.infer<typeof linkOriginSchema>;

export const LINK_CONFIDENCES = ['high', 'medium', 'low'] as const;
export const linkConfidenceSchema = zEnum(LINK_CONFIDENCES);
export type LinkConfidence = z.infer<typeof linkConfidenceSchema>;

/** Pair-wide link signals stored in `pr_link.signals_json` (R2-15): E, O, T, S. */
export const PAIR_LINK_SIGNALS = ['explicit_reference', 'endpoint_overlap', 'timing', 'semantic_agreement'] as const;
export const pairLinkSignalSchema = zEnum(PAIR_LINK_SIGNALS);
export type PairLinkSignal = z.infer<typeof pairLinkSignalSchema>;

/** Signal C is task-specific: shown on the card, never in the shared score (R2-15, UD-18). */
export const CARD_LINK_SIGNALS = [...PAIR_LINK_SIGNALS, 'cited_field_use'] as const;
export const cardLinkSignalSchema = zEnum(CARD_LINK_SIGNALS);
export type CardLinkSignal = z.infer<typeof cardLinkSignalSchema>;

export const JUDGE_AGREEMENTS = ['implements', 'related', 'unrelated', 'unclear'] as const;
export const judgeAgreementSchema = zEnum(JUDGE_AGREEMENTS);
export type JudgeAgreement = z.infer<typeof judgeAgreementSchema>;

/** Derived link flags (design §4 `pr_link` notes; DR4-1; V12). */
export const LINK_FLAGS = ['decision_changed', 'pr_changed_since_rejected', 'signals_disagree'] as const;
export const linkFlagSchema = zEnum(LINK_FLAGS);
export type LinkFlag = z.infer<typeof linkFlagSchema>;

// ── Review items (SM-4) and the queue ─────────────────────────────────────────────────────────────
export const REVIEW_ITEM_STATES = ['needs_review', 'snoozed', 'resolved'] as const;
export const reviewItemStateSchema = zEnum(REVIEW_ITEM_STATES);
export type ReviewItemState = z.infer<typeof reviewItemStateSchema>;

export const REVIEW_OUTCOMES = ['confirmed', 'not_relevant', 'dismissed'] as const;
export const reviewOutcomeSchema = zEnum(REVIEW_OUTCOMES);
export type ReviewOutcome = z.infer<typeof reviewOutcomeSchema>;

export const REMIND_PRESETS = ['in_1_hour', 'tomorrow_0900'] as const;
export const remindPresetSchema = zEnum(REMIND_PRESETS);
export type RemindPreset = z.infer<typeof remindPresetSchema>;

export const QUEUE_ITEM_TYPES = ['impact', 'link', 'decision'] as const;
export const queueItemTypeSchema = zEnum(QUEUE_ITEM_TYPES);
export type QueueItemType = z.infer<typeof queueItemTypeSchema>;

/** Queue state tabs (DR3-2): Needs review · Remind later · Resolved. */
export const QUEUE_TABS = ['needs_review', 'remind_later', 'resolved'] as const;
export const queueTabSchema = zEnum(QUEUE_TABS);
export type QueueTab = z.infer<typeof queueTabSchema>;

/** Item types that carry `allowedActions` (plan §6; design §8). */
export const ITEM_TYPES = ['impact', 'link', 'decision', 'mapping'] as const;
export const itemTypeSchema = zEnum(ITEM_TYPES);
export type ItemType = z.infer<typeof itemTypeSchema>;

/** Every action a server-sent `allowedActions` entry can name (C10). */
export const ITEM_ACTIONS = [
  // impacts (FR-RV-04)
  'confirm',
  'not_relevant',
  'remind_later',
  'dismiss',
  'reopen',
  'retry_analysis',
  // links
  'confirm_link',
  'reject_link',
  // decisions
  'set_status',
  // mappings
  'edit_mapping',
  'verify_mapping',
  'unverify_mapping',
  'remove_mapping',
  // every type
  'retry_evidence',
  'undo',
] as const;
export const itemActionSchema = zEnum(ITEM_ACTIONS);
export type ItemAction = z.infer<typeof itemActionSchema>;

/** Resolving actions: disabled while evidence is unavailable or expired (design §9 item 9, INV-26). */
export const RESOLVING_ACTIONS = [
  'confirm',
  'not_relevant',
  'dismiss',
  'confirm_link',
  'reject_link',
  'set_status',
] as const satisfies readonly ItemAction[];
export type ResolvingAction = (typeof RESOLVING_ACTIONS)[number];

/** Why an offered action is disabled (DR3-8, DR4-3). */
export const DISABLED_REASONS = ['evidence_unavailable', 'checking_evidence'] as const;
export const disabledReasonSchema = zEnum(DISABLED_REASONS);
export type DisabledReason = z.infer<typeof disabledReasonSchema>;

// ── Runs (design §5) ──────────────────────────────────────────────────────────────────────────────
export const RUN_KINDS = ['catchup', 'scan', 'explain'] as const;
export const runKindSchema = zEnum(RUN_KINDS);
export type RunKind = z.infer<typeof runKindSchema>;

export const WINDOW_KINDS = ['automatic', 'custom'] as const;
export const windowKindSchema = zEnum(WINDOW_KINDS);
export type WindowKind = z.infer<typeof windowKindSchema>;

/** A finished run is ready, partial or failed; superseded (newest run wins) and aborted (reset) end it early. */
export const RUN_STATUSES = ['running', 'ready', 'partial', 'failed', 'superseded', 'aborted'] as const;
export const runStatusSchema = zEnum(RUN_STATUSES);
export type RunStatus = z.infer<typeof runStatusSchema>;

/** SM-6 catch-up session states (RA §4). */
export const SESSION_SM_STATES = ['idle', 'fetching', 'analyzing', 'ready', 'partial', 'failed'] as const;
export const sessionSmStateSchema = zEnum(SESSION_SM_STATES);
export type SessionSmState = z.infer<typeof sessionSmStateSchema>;

/** Catch-up stages 1–7, scan stages and explain stages (design §5). */
export const STAGE_NAMES = [
  'resolving_task',
  'reading_sources',
  'reading_pr_diffs',
  'matching_component',
  'drafting_impact',
  'checking_decisions',
  'reading_discussions',
  'extracting_decisions',
  'done',
] as const;
export const stageNameSchema = zEnum(STAGE_NAMES);
export type StageName = z.infer<typeof stageNameSchema>;

export const STAGES_BY_RUN_KIND = {
  catchup: ['resolving_task', 'reading_sources', 'reading_pr_diffs', 'matching_component', 'drafting_impact', 'checking_decisions', 'done'],
  scan: ['reading_discussions', 'extracting_decisions', 'done'],
  explain: ['reading_pr_diffs', 'matching_component', 'drafting_impact', 'done'],
} as const satisfies Record<RunKind, readonly StageName[]>;

export const STAGE_STATUSES = ['pending', 'running', 'done', 'failed'] as const;
export const stageStatusSchema = zEnum(STAGE_STATUSES);
export type StageStatus = z.infer<typeof stageStatusSchema>;

/** One line each in the single Partial banner (DR3-3, K2). A no-mapping run uses its card instead. */
export const PARTIAL_REASONS = ['slack_unreachable', 'github_unreachable', 'slack_history_too_long', 'newer_results_arrived', 'decision_analysis_incomplete'] as const;
export const partialReasonSchema = zEnum(PARTIAL_REASONS);
export type PartialReason = z.infer<typeof partialReasonSchema>;

/** Run-level notices other than Partial reasons. */
export const RUN_NOTICE_KINDS = ['partial', 'budget_paused', 'channels_unreadable'] as const;
export const runNoticeKindSchema = zEnum(RUN_NOTICE_KINDS);
export type RunNoticeKind = z.infer<typeof runNoticeKindSchema>;

// ── LLM ───────────────────────────────────────────────────────────────────────────────────────────
export const LLM_TASKS = ['extract_decisions', 'explain_impact', 'judge_link', 'extract_changes'] as const;
export const llmTaskSchema = zEnum(LLM_TASKS);
export type LlmTask = z.infer<typeof llmTaskSchema>;

export const LEDGER_STATES = ['reserved', 'settled', 'ambiguous'] as const;
export const ledgerStateSchema = zEnum(LEDGER_STATES);
export type LedgerState = z.infer<typeof ledgerStateSchema>;

// ── Store ─────────────────────────────────────────────────────────────────────────────────────────
export const TABLE_CLASSES = ['app', 'ops'] as const;
export const tableClassSchema = zEnum(TABLE_CLASSES);
export type TableClass = z.infer<typeof tableClassSchema>;

/** Entity types for history and undo (`POST /api/entities/:type/:id/undo`). */
export const ENTITY_TYPES = ['review_item', 'pr_link', 'decision', 'component'] as const;
export const entityTypeSchema = zEnum(ENTITY_TYPES);
export type EntityType = z.infer<typeof entityTypeSchema>;
