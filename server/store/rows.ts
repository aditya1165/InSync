// Typed rows of the app and ops tables (design §4), mapped from snake_case SQL rows. JSON columns are
// parsed here, so nothing above the store reads raw column text.
import type {
  AiStatus,
  AppMode,
  AssessmentStatus,
  EvidenceRole,
  HttpMethod,
  HumanStatus,
  ImpactUncertainReason,
  LinkConfidence,
  LinkOrigin,
  LinkState,
  MappingStatus,
  NextAction,
  PairLinkSignal,
  PartialReason,
  PrState,
  RelevanceLabel,
  RelevanceSignal,
  ReviewItemState,
  ReviewOutcome,
  RunKind,
  RunStatus,
  SubjectKind,
  Variant,
  VersionCreator,
  WindowKind,
} from '#shared/enums.ts';
import type { ChangedElement, Citation } from '#shared/dto/cards.ts';

type Raw = Record<string, unknown>;

const str = (v: unknown): string => v as string;
const strOrNull = (v: unknown): string | null => (v === null || v === undefined ? null : (v as string));
const num = (v: unknown): number => v as number;
const numOrNull = (v: unknown): number | null => (v === null || v === undefined ? null : (v as number));
const json = <T>(v: unknown): T => JSON.parse(v as string) as T;
const jsonOrNull = <T>(v: unknown): T | null => (v === null || v === undefined ? null : (JSON.parse(v as string) as T));

export interface Settings {
  readonly mode: AppMode;
  readonly variant: Variant;
  readonly epoch: number;
  readonly studyPersonaId: string | null;
}

export interface ComponentRow {
  readonly id: string;
  readonly name: string;
  readonly version: number;
  readonly mappingVersion: number;
  readonly mappingStatus: MappingStatus;
  readonly outdatedReason: string | null;
  readonly verifiedBy: string | null;
  readonly verifiedAt: string | null;
  readonly verifiedVersion: number | null;
  readonly removedAt: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export const toComponent = (r: Raw): ComponentRow => ({
  id: str(r.id),
  name: str(r.name),
  version: num(r.version),
  mappingVersion: num(r.mapping_version),
  mappingStatus: str(r.mapping_status) as MappingStatus,
  outdatedReason: strOrNull(r.outdated_reason),
  verifiedBy: strOrNull(r.verified_by),
  verifiedAt: strOrNull(r.verified_at),
  verifiedVersion: numOrNull(r.verified_version),
  removedAt: strOrNull(r.removed_at),
  createdAt: str(r.created_at),
  updatedAt: str(r.updated_at),
});

export interface EndpointRow {
  readonly method: HttpMethod;
  readonly pathTemplate: string;
  readonly responseIdentifiers: readonly string[];
}

export const toEndpoint = (r: Raw): EndpointRow => ({
  method: str(r.method) as HttpMethod,
  pathTemplate: str(r.path_template),
  responseIdentifiers: json<string[]>(r.response_identifiers_json),
});

export interface ThreadRef {
  readonly channelId: string;
  readonly rootTs: string;
}

export interface ObservationRow {
  readonly id: number;
  readonly subjectKind: SubjectKind;
  readonly subjectId: string;
  readonly observationNo: number;
  readonly fingerprint: string;
  readonly messageDigests: Readonly<Record<string, string>> | null;
  readonly prState: PrState | null;
  readonly prHeadSha: string | null;
  readonly baseRef: string | null;
  readonly referencedThreads: readonly ThreadRef[] | null;
  readonly observedAt: string;
  readonly lastCheckedAt: string | null;
  readonly lastFailedAt: string | null;
  readonly deletedAt: string | null;
}

export const toObservation = (r: Raw): ObservationRow => ({
  id: num(r.id),
  subjectKind: str(r.subject_kind) as SubjectKind,
  subjectId: str(r.subject_id),
  observationNo: num(r.observation_no),
  fingerprint: str(r.fingerprint),
  messageDigests: jsonOrNull<Record<string, string>>(r.message_digests_json),
  prState: strOrNull(r.pr_state) as PrState | null,
  prHeadSha: strOrNull(r.pr_head_sha),
  baseRef: strOrNull(r.base_ref),
  referencedThreads: jsonOrNull<ThreadRef[]>(r.referenced_threads_json),
  observedAt: str(r.observed_at),
  lastCheckedAt: strOrNull(r.last_checked_at),
  lastFailedAt: strOrNull(r.last_failed_at),
  deletedAt: strOrNull(r.deleted_at),
});

export interface DecisionRow {
  readonly id: string;
  readonly seq: number;
  readonly channelId: string;
  readonly rootTs: string;
  readonly currentVersionId: number | null;
  readonly humanVersionId: number | null;
  readonly humanStatus: HumanStatus | null;
  readonly humanBy: string | null;
  readonly humanAt: string | null;
  readonly supersededBy: string | null;
  readonly version: number;
  readonly createdAt: string;
}

export const toDecision = (r: Raw): DecisionRow => ({
  id: str(r.id),
  seq: num(r.seq),
  channelId: str(r.channel_id),
  rootTs: str(r.root_ts),
  currentVersionId: numOrNull(r.current_version_id),
  humanVersionId: numOrNull(r.human_version_id),
  humanStatus: strOrNull(r.human_status) as HumanStatus | null,
  humanBy: strOrNull(r.human_by),
  humanAt: strOrNull(r.human_at),
  supersededBy: strOrNull(r.superseded_by),
  version: num(r.version),
  createdAt: str(r.created_at),
});

export interface EvidenceEntry {
  readonly ts: string;
  readonly role: EvidenceRole;
  readonly digest: string;
}

export interface VersionRow {
  readonly id: number;
  readonly decisionId: string;
  readonly versionNo: number;
  readonly summary: string;
  readonly aiStatus: AiStatus;
  readonly evidence: readonly EvidenceEntry[];
  readonly sourceObservationId: number;
  readonly promptVersion: string;
  readonly createdAt: string;
  readonly createdBy: VersionCreator;
  readonly createdByPersona: string | null;
  readonly materialChangeFrom: number | null;
}

export const toVersion = (r: Raw): VersionRow => ({
  id: num(r.id),
  decisionId: str(r.decision_id),
  versionNo: num(r.version_no),
  summary: str(r.summary),
  aiStatus: str(r.ai_status) as AiStatus,
  evidence: json<EvidenceEntry[]>(r.evidence_json),
  sourceObservationId: num(r.source_observation_id),
  promptVersion: str(r.prompt_version),
  createdAt: str(r.created_at),
  createdBy: str(r.created_by) as VersionCreator,
  createdByPersona: strOrNull(r.created_by_persona),
  materialChangeFrom: numOrNull(r.material_change_from),
});

export interface LinkRow {
  readonly id: number;
  readonly decisionId: string;
  readonly prNumber: number;
  readonly state: LinkState;
  readonly origin: LinkOrigin;
  readonly decisionVersionId: number;
  readonly confidence: LinkConfidence | null;
  readonly signals: readonly PairLinkSignal[];
  readonly rationale: string | null;
  /** CCR-3: S = unrelated while E is present (V12). */
  readonly signalsDisagree: boolean;
  readonly aiDecisionVersionId: number | null;
  readonly aiConfidence: LinkConfidence | null;
  readonly aiRationale: string | null;
  readonly aiSignalsDisagree: boolean;
  readonly aiJudgedHeadSha: string | null;
  readonly observedHeadSha: string | null;
  readonly rejectedAtHeadSha: string | null;
  readonly judgedAt: string | null;
  readonly decidedBy: string | null;
  readonly decidedAt: string | null;
  readonly version: number;
}

export const toLink = (r: Raw): LinkRow => ({
  id: num(r.id),
  decisionId: str(r.decision_id),
  prNumber: num(r.pr_number),
  state: str(r.state) as LinkState,
  origin: str(r.origin) as LinkOrigin,
  decisionVersionId: num(r.decision_version_id),
  confidence: strOrNull(r.confidence) as LinkConfidence | null,
  signals: json<PairLinkSignal[]>(r.signals_json),
  rationale: strOrNull(r.rationale),
  signalsDisagree: num(r.signals_disagree) === 1,
  aiDecisionVersionId: numOrNull(r.ai_decision_version_id),
  aiConfidence: strOrNull(r.ai_confidence) as LinkConfidence | null,
  aiRationale: strOrNull(r.ai_rationale),
  aiSignalsDisagree: num(r.ai_signals_disagree) === 1,
  aiJudgedHeadSha: strOrNull(r.ai_judged_head_sha),
  observedHeadSha: strOrNull(r.observed_head_sha),
  rejectedAtHeadSha: strOrNull(r.rejected_at_head_sha),
  judgedAt: strOrNull(r.judged_at),
  decidedBy: strOrNull(r.decided_by),
  decidedAt: strOrNull(r.decided_at),
  version: num(r.version),
});

export interface StoredRelevance {
  readonly label: RelevanceLabel;
  readonly signals: readonly RelevanceSignal[];
}

/** A stored uncertain read: a read on another receiver, or a comment- or string-only match. */
export interface StoredUncertainRead {
  readonly field: string;
  readonly receiver: string | null;
  readonly path: string;
  readonly line: number;
  readonly ref: Citation['ref'];
}

export interface AssessmentRow {
  readonly id: number;
  readonly prNumber: number;
  readonly componentId: string;
  readonly factKey: string;
  readonly inputSignature: string | null;
  readonly prHeadSha: string;
  readonly mappingVersion: number;
  readonly status: AssessmentStatus;
  readonly relevance: StoredRelevance;
  readonly changedElements: readonly Omit<ChangedElement, 'label'>[];
  readonly citations: readonly Citation[];
  readonly uncertainReads: readonly StoredUncertainRead[];
  readonly uncertainReasons: readonly ImpactUncertainReason[];
  readonly sourceObservationId: number;
  readonly explanation: string | null;
  readonly nextActions: readonly NextAction[];
  readonly promptVersion: string | null;
  readonly model: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export const toAssessment = (r: Raw): AssessmentRow => ({
  id: num(r.id),
  prNumber: num(r.pr_number),
  componentId: str(r.component_id),
  factKey: str(r.fact_key),
  inputSignature: strOrNull(r.input_signature),
  prHeadSha: str(r.pr_head_sha),
  mappingVersion: num(r.mapping_version),
  status: str(r.status) as AssessmentStatus,
  relevance: json<StoredRelevance>(r.relevance_json),
  changedElements: json<Omit<ChangedElement, 'label'>[]>(r.changed_elements_json),
  citations: json<Citation[]>(r.citations_json),
  uncertainReads: json<StoredUncertainRead[]>(r.uncertain_reads_json),
  uncertainReasons: json<ImpactUncertainReason[]>(r.uncertain_reasons_json),
  sourceObservationId: num(r.source_observation_id),
  explanation: strOrNull(r.explanation),
  nextActions: json<NextAction[]>(r.next_actions_json),
  promptVersion: strOrNull(r.prompt_version),
  model: strOrNull(r.model),
  createdAt: str(r.created_at),
  updatedAt: str(r.updated_at),
});

export interface ReviewItemRow {
  readonly id: number;
  readonly personaId: string;
  readonly prNumber: number;
  readonly componentId: string;
  readonly currentAssessmentId: number;
  readonly reviewedAssessmentId: number | null;
  readonly state: ReviewItemState;
  readonly outcome: ReviewOutcome | null;
  readonly snoozeUntil: string | null;
  readonly updatedSinceReview: boolean;
  readonly version: number;
}

export const toReviewItem = (r: Raw): ReviewItemRow => ({
  id: num(r.id),
  personaId: str(r.persona_id),
  prNumber: num(r.pr_number),
  componentId: str(r.component_id),
  currentAssessmentId: num(r.current_assessment_id),
  reviewedAssessmentId: numOrNull(r.reviewed_assessment_id),
  state: str(r.state) as ReviewItemState,
  outcome: strOrNull(r.outcome) as ReviewOutcome | null,
  snoozeUntil: strOrNull(r.snooze_until),
  updatedSinceReview: num(r.updated_since_review) === 1,
  version: num(r.version),
});

/** The saved view of the newest catch-up for persona × task (R2-8): IDs only. */
export interface SavedView {
  readonly runId: string;
  readonly status: RunStatus;
  readonly cardIds: readonly string[];
  readonly pinnedAssessmentIds: readonly number[];
  readonly droppedExplanations?: readonly number[];
  readonly window: { readonly since: string; readonly until: string; readonly kind: WindowKind };
  readonly coverage: {
    readonly slackThreadsSince: string | null;
    readonly knownThreads: { readonly refreshed: number; readonly total: number } | null;
  };
  readonly updatedAt: string;
  /** CCR-2: each Partial reason once, for the banner (DR3-3). */
  readonly partialReasons: readonly PartialReason[];
}

export interface CatchupStateRow {
  readonly personaId: string;
  readonly taskId: number;
  readonly windowStart: string | null;
  readonly lastCatchupAt: string | null;
  readonly lastRunId: string | null;
  readonly lastView: SavedView | null;
  readonly version: number;
}

export const toCatchupState = (r: Raw): CatchupStateRow => ({
  personaId: str(r.persona_id),
  taskId: num(r.task_id),
  windowStart: strOrNull(r.window_start),
  lastCatchupAt: strOrNull(r.last_catchup_at),
  lastRunId: strOrNull(r.last_run_id),
  lastView: jsonOrNull<SavedView>(r.last_view_json),
  version: num(r.version),
});

export interface RunRow {
  readonly id: string;
  readonly personaId: string;
  readonly taskId: number | null;
  readonly kind: RunKind;
  readonly mode: AppMode;
  readonly variant: Variant;
  readonly windowKind: WindowKind;
  readonly since: string;
  readonly upperBound: string;
  readonly epoch: number;
  readonly status: RunStatus;
  readonly coverageBound: string | null;
  readonly stageTimingsMs: Readonly<Record<string, number>>;
  readonly startedAt: string;
  readonly finishedAt: string | null;
  readonly seq: number;
}

export const toRun = (r: Raw): RunRow => ({
  id: str(r.id),
  personaId: str(r.persona_id),
  taskId: numOrNull(r.task_id),
  kind: str(r.kind) as RunKind,
  mode: str(r.mode) as AppMode,
  variant: str(r.variant) as Variant,
  windowKind: str(r.window_kind) as WindowKind,
  since: str(r.since),
  upperBound: str(r.upper_bound),
  epoch: num(r.epoch),
  status: str(r.status) as RunStatus,
  coverageBound: strOrNull(r.coverage_bound),
  stageTimingsMs: json<Record<string, number>>(r.stage_timings_json),
  startedAt: str(r.started_at),
  finishedAt: strOrNull(r.finished_at),
  seq: num(r.seq),
});

export interface AuditRow {
  readonly id: number;
  readonly at: string;
  readonly actor: string;
  readonly entityType: string;
  readonly entityId: string;
  readonly action: string;
  readonly before: unknown;
  readonly after: unknown;
  readonly undoesEventId: number | null;
}

export const toAudit = (r: Raw): AuditRow => ({
  id: num(r.id),
  at: str(r.at),
  actor: str(r.actor),
  entityType: str(r.entity_type),
  entityId: str(r.entity_id),
  action: str(r.action),
  before: jsonOrNull<unknown>(r.before_json),
  after: jsonOrNull<unknown>(r.after_json),
  undoesEventId: numOrNull(r.undoes_event_id),
});

export interface LedgerRow {
  readonly id: number;
  readonly day: string;
  readonly state: 'reserved' | 'settled' | 'ambiguous';
  readonly reservedMaxCost: number;
  readonly actualCost: number | null;
}

export const toLedger = (r: Raw): LedgerRow => ({
  id: num(r.id),
  day: str(r.day),
  state: str(r.state) as LedgerRow['state'],
  reservedMaxCost: num(r.reserved_max_cost),
  actualCost: numOrNull(r.actual_cost),
});
