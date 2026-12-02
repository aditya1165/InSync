// The only commands the pipeline may call (design §3: beginRun, installObservation, submitSuggestions,
// finishRun; V-13, R2-4). The pipeline imports this file and nothing else from commands/; the
// composition root passes it a PipelineCommands object. WP4 implements; WP0 fixes the signatures.
import type { Clock } from '#shared/clock.ts';
import type {
  AiStatus,
  AppMode,
  EvidenceRole,
  ImpactUncertainReason,
  JudgeAgreement,
  LinkConfidence,
  NextAction,
  PartialReason,
  PairLinkSignal,
  PrState,
  RelevanceLabel,
  RelevanceSignal,
  RunKind,
  SubjectKind,
  Variant,
  WindowKind,
} from '#shared/enums.ts';
import type { ChangedElement, Citation, UncertainRead } from '#shared/dto/cards.ts';
import { isMaterialChange } from '../rules/materiality.ts';
import { cursorTarget, type CursorInput } from '../rules/sm/sm6-session.ts';
import type { Store } from '../store/db.ts';
import { subjectIds } from '../store/repos/read.ts';
import type { SavedView, VersionRow } from '../store/rows.ts';
import { fail, runCommand, SYSTEM, type Tx } from './core.ts';
import type { CommandResult } from './result.ts';
import { recomputeStaleLinks } from './staleLinks.ts';

export interface SubjectRef {
  readonly kind: SubjectKind;
  /** slack_thread: `<channelId>:<rootTs>`; pr: the PR number; component: the component ID. */
  readonly id: string;
}

// ── beginRun ──────────────────────────────────────────────────────────────────────────────────────
export interface BeginRunInput {
  readonly runId: string;
  readonly personaId: string;
  readonly taskId: number | null;
  readonly kind: RunKind;
  readonly windowKind: WindowKind;
  /** The custom range start, or null for the automatic window. */
  readonly customSince: string | null;
  /** The fixed upper bound captured at admission. */
  readonly upperBound: string;
  readonly epoch: number;
  readonly mode: AppMode;
  readonly variant: Variant;
}

/**
 * What admission captures, read in the same transaction that resolves the window (design §5):
 * `since` = custom ?? catchup_state.window_start ?? persist(now − default window) (V-17), and for a
 * catch-up each component's mapping_version and the task's component-set digest (OV-7, K-7), which
 * submitSuggestions and finishRun later compare.
 */
export interface BeginRunResult {
  readonly since: string;
  readonly captured: { readonly mappingVersions: Readonly<Record<string, number>>; readonly componentSetDigest: string } | null;
}

// ── installObservation ───────────────────────────────────────────────────────────────────────────
export type ObservationOutcome =
  | {
      readonly kind: 'observed';
      readonly fingerprint: string;
      /** The observation number current when the fetch began; null if none existed (OV4-11). */
      readonly expectedObservationNo: number | null;
      readonly messageDigests?: Readonly<Record<string, string>>;
      readonly prState?: PrState;
      readonly prHeadSha?: string;
      readonly baseRef?: string;
      readonly referencedThreads?: ReadonlyArray<{ readonly channelId: string; readonly rootTs: string }>;
    }
  /** Sets last_failed_at on the current observation; changes nothing else (W2). */
  | { readonly kind: 'failed'; readonly code: string }
  /** A thread- or message-level Slack "not found": sets deleted_at, counts as read (X7, X9). */
  | { readonly kind: 'deleted'; readonly code: string }
  /** A pinned-revision read records only its outcome, never a fingerprint (OV5-5). */
  | { readonly kind: 'pinned_read'; readonly ok: boolean };

export interface InstallObservationInput {
  readonly subject: SubjectRef;
  readonly epoch: number;
  readonly outcome: ObservationOutcome;
  readonly expected?: { readonly observationNo: number; readonly lastCheckedAt: string | null; readonly lastFailedAt: string | null; readonly deletedAt: string | null } | null;
}

export interface InstallObservationResult {
  /** installed: new current observation; reused: identical fingerprint (V1-A); refused: the subject moved on (OV4-11); recorded: an outcome only. */
  readonly status: 'installed' | 'reused' | 'refused' | 'recorded';
  readonly observationId: number | null;
  readonly observationNo: number | null;
}

// ── submitSuggestions (actor = system; one transaction per completed card) ────────────────────────
export interface CapturedState {
  readonly observations: ReadonlyArray<{ readonly subject: SubjectRef; readonly observationNo: number }>;
  readonly mappingVersions: Readonly<Record<string, number>>;
  /** The task's component-set digest captured at admission (OV-7, K-7); null for a scan. */
  readonly componentSetDigest: string | null;
}

export interface AssessmentSuggestion {
  readonly prNumber: number;
  readonly componentId: string;
  readonly factKey: string;
  readonly inputSignature?: string;
  readonly prHeadSha: string;
  readonly mappingVersion: number;
  readonly status: 'ready' | 'failed';
  readonly relevance: { readonly label: RelevanceLabel; readonly signals: readonly RelevanceSignal[] };
  readonly changedElements: readonly Omit<ChangedElement, 'label'>[];
  readonly citations: readonly Citation[];
  readonly uncertainReasons: readonly ImpactUncertainReason[];
  /** CCR-5: reads on another receiver, or comment- or string-only matches, shown with "Impact uncertain". */
  readonly uncertainReads: readonly UncertainRead[];
  readonly explanation: string | null;
  readonly nextActions: readonly NextAction[];
  readonly promptVersion: string;
  readonly model: string;
  readonly prObservationNo: number;
}

export interface DecisionReading {
  readonly channelId: string;
  readonly rootTs: string;
  readonly summary: string;
  readonly aiStatus: AiStatus;
  readonly evidence: ReadonlyArray<{ readonly ts: string; readonly role: EvidenceRole; readonly digest: string }>;
  readonly threadObservationNo: number;
  readonly promptVersion: string;
}

/**
 * One successful judgment of a (current decision version, PR) pair. Failed or skipped judgments are not
 * submitted, so they change nothing (UD-29). `no_suggestion` carries judge_link's agreement: only
 * `unrelated` moves a Suggested link to the hidden not_suggested (UD-29); decided links record every
 * outcome in ai_* only (W-3).
 */
export interface LinkJudgment {
  readonly channelId: string;
  readonly rootTs: string;
  readonly prNumber: number;
  readonly prHeadSha: string;
  /** CCR-6: what the judge read. A batch whose judged version or observations moved on is discarded. */
  readonly decisionVersionId: number;
  readonly threadObservationNo: number;
  readonly prObservationNo: number;
  readonly outcome:
    | {
        readonly kind: 'scored';
        readonly confidence: LinkConfidence;
        readonly signals: readonly PairLinkSignal[];
        readonly rationale: string;
        /** CCR-3: judge_link's agreement, and E with S = unrelated ("signals disagree", V12). */
        readonly agreement: JudgeAgreement | null;
        readonly signalsDisagree: boolean;
      }
    | { readonly kind: 'no_suggestion'; readonly agreement: JudgeAgreement };
}

export interface SuggestionBatch {
  readonly runId: string;
  readonly personaId: string;
  readonly taskId: number | null;
  readonly captured: CapturedState;
  readonly assessments: readonly AssessmentSuggestion[];
  readonly decisionReadings: readonly DecisionReading[];
  readonly linkJudgments: readonly LinkJudgment[];
  /** Positive evidence only: a mapped path missing at head (SM-5, V-25). */
  readonly mappingsOutdated: ReadonlyArray<{ readonly componentId: string; readonly reason: string }>;
}

export interface SubmitSuggestionsInput {
  readonly actor: 'system';
  readonly epoch: number;
  readonly batch: SuggestionBatch;
}

export interface SubmitSuggestionsResult {
  /** false: the batch was discarded by compare-and-swap and the run must end Partial (V1-A). */
  readonly applied: boolean;
  readonly discardReason: 'observation_moved' | 'mapping_changed' | 'component_set_changed' | null;
  readonly assessmentIds: readonly number[];
}

// ── finishRun ─────────────────────────────────────────────────────────────────────────────────────
export interface FinishRunInput {
  readonly runId: string;
  readonly personaId: string;
  readonly taskId: number | null;
  readonly epoch: number;
  readonly status: 'ready' | 'partial' | 'failed' | 'superseded' | 'aborted';
  readonly cursor: Omit<CursorInput, 'status'>;
  readonly coverage: { readonly slackThreadsSince: string | null; readonly knownThreads: { readonly refreshed: number; readonly total: number } | null };
  /** The newest catch-up's ordered card IDs and pinned assessments (R2-8); null for scan/explain. */
  readonly view: { readonly cardIds: readonly string[]; readonly pinnedAssessmentIds: readonly number[]; readonly droppedExplanations?: readonly number[] } | null;
  /** An explain run updates only its card's pinned assessment, and only if last_run_id still equals the catch-up it came from (OV-8, K-13). */
  readonly explainPin: { readonly catchupRunId: string; readonly cardId: string; readonly assessmentId: number } | null;
  /** CCR-2: each reason once, saved with the view for the Partial banner (DR3-3). Empty unless Partial. */
  readonly partialReasons: readonly PartialReason[];
  readonly stageTimingsMs: Readonly<Record<string, number>>;
  readonly totals: Readonly<Record<string, number>>;
}

export interface FinishRunResult {
  readonly cursorMovedTo: string | null;
  /** false when a newer catch-up for persona × task owns the saved view (compare-and-swap on last_run_id). */
  readonly viewSaved: boolean;
}

export interface PipelineCommands {
  beginRun(input: BeginRunInput): CommandResult<BeginRunResult>;
  installObservation(input: InstallObservationInput): CommandResult<InstallObservationResult>;
  submitSuggestions(input: SubmitSuggestionsInput): CommandResult<SubmitSuggestionsResult>;
  finishRun(input: FinishRunInput): CommandResult<FinishRunResult>;
}

export function createPipelineCommands(store: Store, clock: Clock): PipelineCommands {
  const system = <T>(epoch: number, body: (tx: Tx) => T) => runCommand(store, clock, { actor: SYSTEM, epoch }, body);
  return {
    beginRun: (input) => system(input.epoch, (tx) => beginRun(tx, input)),
    installObservation: (input) => system(input.epoch, (tx) => installObservation(tx, input)),
    submitSuggestions: (input) => system(input.epoch, (tx) => submitSuggestions(tx, input.batch)),
    finishRun: (input) => system(input.epoch, (tx) => finishRun(tx, input)),
  };
}

// ── beginRun (design §5 admission; V-17, R2-7, OV-7, K-7) ───────────────────────────────────────────
function beginRun(tx: Tx, input: BeginRunInput): BeginRunResult {
  if (tx.read.getRun(input.runId) !== null) fail('VALIDATION', `Run ${input.runId} already exists.`);
  const defaultStart = new Date(Date.parse(tx.now) - tx.env.limits.window.defaultDays * 86_400_000).toISOString();
  let windowStart: string | null = null;
  if (input.taskId !== null) {
    const state = tx.read.getCatchupState(input.personaId, input.taskId);
    windowStart = state?.windowStart ?? null;
    // The first catch-up persists window_start = now − default window, whatever its window kind (V-17).
    if (input.kind === 'catchup' && windowStart === null) {
      windowStart = defaultStart;
      if (state) tx.write.updateCatchupState(input.personaId, input.taskId, { window_start: windowStart });
      else tx.write.insertCatchupState({ personaId: input.personaId, taskId: input.taskId, windowStart });
      tx.audit('catchup_state', `${input.personaId}:${input.taskId}`, 'window_start', null, { windowStart });
    }
  }
  const since = input.customSince ?? windowStart ?? defaultStart;
  tx.write.insertRun({
    id: input.runId,
    persona_id: input.personaId,
    task_id: input.taskId,
    kind: input.kind,
    mode: input.mode,
    variant: input.variant,
    window_kind: input.windowKind,
    since,
    upper_bound: input.upperBound,
    epoch: input.epoch,
    status: 'running',
    started_at: tx.now,
  });
  if (input.taskId === null) return { since, captured: null };
  const ids = tx.read.getTaskComponentIds(input.taskId);
  return {
    since,
    captured: {
      mappingVersions: Object.fromEntries(ids.map((id) => [id, tx.read.getComponent(id)!.mappingVersion])),
      componentSetDigest: tx.read.componentSetDigest(input.taskId),
    },
  };
}

// ── installObservation (design §4, §9 item 4; R2-3, OV-1, V1-A, OV4-3, OV4-11, W2, OV5-5, X7, X9) ───
/** The fingerprint of a deleted thread that was never observed (a tombstone, so X9 has a row to mark). */
const DELETED_FINGERPRINT = 'deleted';

function installObservation(tx: Tx, input: InstallObservationInput): InstallObservationResult {
  const { subject, outcome } = input;
  const current = tx.read.getCurrentObservation(subject.kind, subject.id);
  const recorded = (): InstallObservationResult => ({ status: 'recorded', observationId: current?.id ?? null, observationNo: current?.observationNo ?? null });
  const refused = (): InstallObservationResult => ({ ...recorded(), status: 'refused' });
  if (input.expected !== undefined) {
    const { expected } = input;
    const availabilityMoved = (current?.deletedAt ?? null) !== (expected?.deletedAt ?? null)
      || (current?.lastFailedAt ?? null) !== (expected?.lastFailedAt ?? null);
    if (outcome.kind === 'observed' && (current?.observationNo ?? null) === (expected?.observationNo ?? null) && availabilityMoved) return refused();
    if (outcome.kind !== 'observed' && ((current?.observationNo ?? null) !== (expected?.observationNo ?? null)
      || (current?.lastCheckedAt ?? null) !== (expected?.lastCheckedAt ?? null) || availabilityMoved)) return refused();
  }
  const touch = (fields: { last_checked_at?: string; last_failed_at?: string; deleted_at?: string | null }, action: string) => {
    tx.write.updateObservation(current!.id, fields);
    tx.audit('source_observation', String(current!.id), action, null, fields);
  };

  switch (outcome.kind) {
    case 'observed': {
      const isThread = subject.kind === 'slack_thread';
      const isPr = subject.kind === 'pr';
      if (!isThread && outcome.messageDigests !== undefined) fail('VALIDATION', 'Message digests are for Slack threads only.');
      if (!isPr && (outcome.prState !== undefined || outcome.prHeadSha !== undefined || outcome.baseRef !== undefined || outcome.referencedThreads !== undefined)) {
        fail('VALIDATION', 'PR state, base branch and referenced threads are for PRs only.');
      }
      // An identical fingerprint reuses the current observation and records the check (V1-A, OV4-3).
      if (current && current.fingerprint === outcome.fingerprint) {
        touch({ last_checked_at: tx.now, ...(current.deletedAt !== null ? { deleted_at: null } : {}) }, 'checked');
        return { status: 'reused', observationId: current.id, observationNo: current.observationNo };
      }
      // Otherwise only if the observation current when the fetch began is still current (OV4-11).
      if ((current?.observationNo ?? null) !== outcome.expectedObservationNo) {
        return refused();
      }
      const observationNo = (current?.observationNo ?? 0) + 1;
      const id = tx.write.insertObservation({
        subjectKind: subject.kind,
        subjectId: subject.id,
        observationNo,
        fingerprint: outcome.fingerprint,
        messageDigests: isThread ? (outcome.messageDigests ?? {}) : null,
        prState: isPr ? (outcome.prState ?? null) : null,
        prHeadSha: isPr ? (outcome.prHeadSha ?? null) : null,
        baseRef: isPr ? (outcome.baseRef ?? null) : null,
        referencedThreads: isPr ? (outcome.referencedThreads ?? []) : null,
        observedAt: tx.now,
        lastCheckedAt: tx.now,
        deletedAt: null,
      });
      tx.audit('source_observation', String(id), 'installed', null, { subjectKind: subject.kind, subjectId: subject.id, observationNo });
      if (isPr) recomputeStaleLinks(tx, { prNumber: Number(subject.id) });
      return { status: 'installed', observationId: id, observationNo };
    }
    case 'failed':
      // Sets last_failed_at and changes nothing else (W2).
      if (current) touch({ last_failed_at: tx.now }, 'failed');
      return recorded();
    case 'pinned_read':
      // A pinned revision records only its outcome; the current observation never rolls back (OV5-5).
      if (current) touch(outcome.ok ? { last_checked_at: tx.now } : { last_failed_at: tx.now }, outcome.ok ? 'pinned_read' : 'pinned_read_failed');
      return recorded();
    case 'deleted': {
      if (subject.kind !== 'slack_thread') fail('VALIDATION', 'Only a Slack thread can be reported deleted (X7).');
      // Positive evidence of deletion: counts as read (X7, X9).
      if (current) {
        touch({ deleted_at: tx.now, last_checked_at: tx.now }, 'deleted');
        return recorded();
      }
      const id = tx.write.insertObservation({
        subjectKind: subject.kind,
        subjectId: subject.id,
        observationNo: 1,
        fingerprint: DELETED_FINGERPRINT,
        messageDigests: {},
        prState: null,
        baseRef: null,
        referencedThreads: null,
        observedAt: tx.now,
        lastCheckedAt: tx.now,
        deletedAt: tx.now,
      });
      tx.audit('source_observation', String(id), 'deleted', null, { subjectKind: subject.kind, subjectId: subject.id, observationNo: 1 });
      return { status: 'recorded', observationId: id, observationNo: 1 };
    }
  }
}

// ── submitSuggestions (design §9 items 3–4; R2-3, OV-7, V1-A, INV-03, INV-23, W-3, K3, UD-29) ────────
function discard(reason: NonNullable<SubmitSuggestionsResult['discardReason']>): SubmitSuggestionsResult {
  return { applied: false, discardReason: reason, assessmentIds: [] };
}

function submitSuggestions(tx: Tx, batch: SuggestionBatch): SubmitSuggestionsResult {
  const { read } = tx;
  // Compare-and-swap, inside the transaction: every observation analyzed is still current…
  const currentNo = (kind: SubjectKind, id: string) => read.getCurrentObservation(kind, id)?.observationNo ?? null;
  const analyzed = [
    ...batch.captured.observations.map((o) => ({ kind: o.subject.kind, id: o.subject.id, no: o.observationNo })),
    ...batch.assessments.map((a) => ({ kind: 'pr' as const, id: subjectIds.pr(a.prNumber), no: a.prObservationNo })),
    ...batch.decisionReadings.map((r) => ({ kind: 'slack_thread' as const, id: subjectIds.thread(r.channelId, r.rootTs), no: r.threadObservationNo })),
  ];
  if (analyzed.some((o) => currentNo(o.kind, o.id) !== o.no)) return discard('observation_moved');
  // CCR-6: a link judgment read one decision version and one observation of each side; if any moved on, the batch is stale.
  const judgedStale = batch.linkJudgments.some((j) => {
    const decision = read.getDecisionByThread(j.channelId, j.rootTs);
    return (
      decision === null ||
      decision.currentVersionId !== j.decisionVersionId ||
      currentNo('slack_thread', subjectIds.thread(j.channelId, j.rootTs)) !== j.threadObservationNo ||
      currentNo('pr', subjectIds.pr(j.prNumber)) !== j.prObservationNo
    );
  });
  if (judgedStale) return discard('observation_moved');
  // …every mapping version analyzed is current…
  const mappings = [...Object.entries(batch.captured.mappingVersions), ...batch.assessments.map((a) => [a.componentId, a.mappingVersion] as const)];
  if (mappings.some(([id, v]) => read.getComponent(id)?.mappingVersion !== v)) return discard('mapping_changed');
  // …and the task's component set is the one captured at admission (OV-7, K-7). The epoch is the fence.
  if (batch.taskId !== null && batch.captured.componentSetDigest !== null && read.componentSetDigest(batch.taskId) !== batch.captured.componentSetDigest) {
    return discard('component_set_changed');
  }

  for (const o of batch.mappingsOutdated) markOutdated(tx, o.componentId, o.reason);
  const assessmentIds = batch.assessments.map((a) => publishAssessment(tx, batch.personaId, a));
  for (const r of batch.decisionReadings) publishReading(tx, r);
  for (const j of batch.linkJudgments) publishJudgment(tx, j);
  return { applied: true, discardReason: null, assessmentIds };
}

/** Positive evidence only ("path missing at head"); "could not inspect" never reaches here (V-25). */
function markOutdated(tx: Tx, componentId: string, reason: string): void {
  const c = tx.read.getComponent(componentId) ?? fail('VALIDATION', `No mapping ${componentId}.`);
  if (c.outdatedReason === reason) return;
  tx.write.updateComponent(c.id, { outdated_reason: reason, updated_at: tx.now });
  tx.audit('component', c.id, 'outdated', { outdatedReason: c.outdatedReason }, { outdatedReason: reason });
}

function publishAssessment(tx: Tx, personaId: string, s: AssessmentSuggestion): number {
  const { read, write } = tx;
  if (read.getComponent(s.componentId) === null) fail('VALIDATION', `No mapping ${s.componentId}.`);
  const prObservation = read.getObservationByNo('pr', subjectIds.pr(s.prNumber), s.prObservationNo)!;
  // Facts (identical under one fact key, but refreshed so refs carry the newest head).
  const facts = {
    pr_head_sha: s.prHeadSha,
    ...(s.inputSignature === undefined ? {} : { input_signature: s.inputSignature }),
    mapping_version: s.mappingVersion,
    relevance_json: JSON.stringify(s.relevance),
    changed_elements_json: JSON.stringify(s.changedElements),
    citations_json: JSON.stringify(s.citations),
    uncertain_reasons_json: JSON.stringify(s.uncertainReasons),
    uncertain_reads_json: JSON.stringify(s.uncertainReads),
    source_observation_id: prObservation.id,
    updated_at: tx.now,
  };
  const generated = { status: s.status, explanation: s.explanation, next_actions_json: JSON.stringify(s.nextActions), prompt_version: s.promptVersion, model: s.model };
  const existing = read.getAssessmentByKey(s.prNumber, s.componentId, s.factKey);
  let id: number;
  if (!existing) {
    id = write.insertAssessment({ pr_number: s.prNumber, component_id: s.componentId, fact_key: s.factKey, ...facts, ...generated, created_at: tx.now });
    tx.audit('assessment', String(id), 'created', null, { prNumber: s.prNumber, componentId: s.componentId, status: s.status });
  } else {
    id = existing.id;
    // A ready assessment keeps its explanation unless a new one arrives (a prompt or model change
    // regenerates it, OV4-9); a failed regeneration never replaces a ready one. A failed or outdated
    // assessment is regenerated in place (OV5-13).
    const keep = existing.status === 'ready' && (s.status === 'failed' || s.explanation === null);
    write.updateAssessment(id, keep ? { ...facts, input_signature: s.status === 'failed' ? existing.inputSignature : s.inputSignature ?? existing.inputSignature } : { ...facts, ...generated });
    tx.audit('assessment', String(id), keep ? 'refreshed' : 'regenerated', { status: existing.status }, { status: keep ? existing.status : s.status });
  }
  // A new fact key outdates the pair's earlier ready assessments (SM-3 fact_key_changed).
  for (const other of read.listAssessmentsForPair(s.prNumber, s.componentId)) {
    if (other.id !== id && other.status === 'ready') {
      write.updateAssessment(other.id, { status: 'outdated', updated_at: tx.now });
      tx.audit('assessment', String(other.id), 'outdated', { status: 'ready' }, { status: 'outdated' });
    }
  }
  // The run persona's review item points at the current assessment (impacts are personal, FR-RV-10).
  const item = read.getReviewItemByKey(personaId, s.prNumber, s.componentId);
  if (!item) {
    if (s.relevance.label !== 'excluded') {
      const itemId = write.insertReviewItem({ persona_id: personaId, pr_number: s.prNumber, component_id: s.componentId, current_assessment_id: id, state: 'needs_review' });
      tx.audit('review_item', String(itemId), 'created', null, { currentAssessmentId: id, state: 'needs_review' });
    }
  } else if (item.currentAssessmentId !== id) {
    // Another row for the same pair means another fact key: re-queue a resolved review (INV-23, SM-4).
    const requeue = item.state === 'resolved';
    write.updateReviewItem(item.id, {
      current_assessment_id: id,
      ...(requeue ? { state: 'needs_review', outcome: null } : {}),
      updated_since_review: item.reviewedAssessmentId !== null ? 1 : item.updatedSinceReview ? 1 : 0,
    });
    tx.audit('review_item', String(item.id), 'assessment_changed', { currentAssessmentId: item.currentAssessmentId, state: item.state }, { currentAssessmentId: id, state: requeue ? 'needs_review' : item.state });
  }
  return id;
}

const facts = (v: Pick<VersionRow, 'summary' | 'aiStatus' | 'evidence'> | DecisionReading) => ({ summary: v.summary, aiStatus: v.aiStatus, evidence: v.evidence });

/** A reading of a thread: a decision keyed by (channel, root_ts), a new version only on a material change (R2-1, D8). */
function publishReading(tx: Tx, r: DecisionReading): void {
  const { read, write } = tx;
  const observation = read.getObservationByNo('slack_thread', subjectIds.thread(r.channelId, r.rootTs), r.threadObservationNo)!;
  const decision = read.getDecisionByThread(r.channelId, r.rootTs);
  const version = (decisionId: string, versionNo: number, from: number | null) =>
    write.insertVersion({
      decisionId,
      versionNo,
      summary: r.summary,
      aiStatus: r.aiStatus,
      evidence: r.evidence,
      sourceObservationId: observation.id,
      promptVersion: r.promptVersion,
      at: tx.now,
      createdBy: 'ai_reread',
      createdByPersona: null,
      materialChangeFrom: from,
    });
  if (!decision) {
    const seq = read.maxDecisionSeq() + 1;
    const id = `DEC-${seq}`;
    write.insertDecision({ id, seq, channelId: r.channelId, rootTs: r.rootTs, at: tx.now });
    const versionId = version(id, 1, null);
    write.updateDecision(id, { current_version_id: versionId, version: 1 });
    tx.audit('decision', id, 'extracted', null, { currentVersionId: versionId });
    tx.audit('decision_version', String(versionId), 'created', null, { decisionId: id, versionNo: 1 });
    return;
  }
  const current = read.getVersion(decision.currentVersionId!)!;
  if (!isMaterialChange(facts(current), facts(r))) return;
  const last = read.listVersions(decision.id).at(-1)!;
  // AI writes only a new version and current_version_id; the human status stays on its version (INV-03).
  const versionId = version(decision.id, last.versionNo + 1, current.id);
  write.updateDecision(decision.id, { current_version_id: versionId });
  tx.audit('decision', decision.id, 'reread', { currentVersionId: current.id }, { currentVersionId: versionId });
  tx.audit('decision_version', String(versionId), 'created', null, { decisionId: decision.id, versionNo: last.versionNo + 1, materialChangeFrom: current.id });
}

/** One successful judgment of (current decision version, PR) (design §4 pr_link; K3, W-3, UD-29). */
function publishJudgment(tx: Tx, j: LinkJudgment): void {
  const { read, write } = tx;
  const decision = read.getDecisionByThread(j.channelId, j.rootTs) ?? fail('VALIDATION', `No decision for thread ${j.channelId}:${j.rootTs}.`);
  const versionId = decision.currentVersionId!;
  const scored = j.outcome.kind === 'scored' ? j.outcome : null;
  const ruleOnly = scored?.agreement === null;
  const unrelated = j.outcome.kind === 'no_suggestion' && j.outcome.agreement === 'unrelated';
  const judged = { observed_head_sha: j.prHeadSha, judged_at: tx.now };
  const score = scored
    ? { confidence: scored.confidence, signals_json: JSON.stringify(scored.signals), rationale: scored.rationale, signals_disagree: scored.signalsDisagree ? 1 : 0 }
    : { signals_disagree: 0 };
  const link = read.getLinkByPair(decision.id, j.prNumber);
  if (ruleOnly && link) return;
  let id: number;
  let after: string;
  if (!link) {
    after = scored ? 'suggested' : 'not_suggested';
    id = write.insertLink({ decision_id: decision.id, pr_number: j.prNumber, state: after, origin: 'ai', decision_version_id: versionId, ...score,
      ...(ruleOnly ? { observed_head_sha: j.prHeadSha } : judged) });
  } else if (link.state === 'suggested' || link.state === 'not_suggested') {
    // Scored → Suggested (K3). Only an explicit "unrelated" hides a Suggested link (UD-29); any other
    // no-suggestion outcome leaves it Suggested, judged on this version.
    after = scored ? 'suggested' : link.state === 'suggested' && !unrelated ? 'suggested' : 'not_suggested';
    id = link.id;
    write.updateLink(id, { state: after, decision_version_id: versionId, ...score, ...judged });
  } else {
    // A decided (or stale) link: every outcome goes into ai_* only and never changes state (W-3, OV6-5).
    after = link.state;
    id = link.id;
    write.updateLink(id, {
      ai_decision_version_id: versionId,
      ai_confidence: scored?.confidence ?? null,
      ai_rationale: scored?.rationale ?? null,
      ai_signals_disagree: scored?.signalsDisagree ? 1 : 0,
      ai_judged_head_sha: j.prHeadSha,
      ...judged,
    });
  }
  tx.audit('pr_link', String(id), 'judged', link ? { state: link.state } : null, { state: after, decisionVersionId: versionId, headSha: j.prHeadSha, scored: scored !== null });
}

// ── finishRun (design §5 stage 7; D13, R2-7, R2-8, V6, W1, V-19, OV-8, K-13; INV-22) ───────────────
function finishRun(tx: Tx, input: FinishRunInput): FinishRunResult {
  const { read, write } = tx;
  const run = read.getRun(input.runId);
  if (!run || run.personaId !== input.personaId) fail('NOT_FOUND', `No run ${input.runId}.`);
  if (run.status !== 'running') fail('VALIDATION', `Run ${run.id} already finished (${run.status}).`);
  write.updateRun(run.id, {
    status: input.status,
    finished_at: tx.now,
    coverage_bound: input.coverage.slackThreadsSince,
    stage_timings_json: JSON.stringify(input.stageTimingsMs),
    totals_json: JSON.stringify(input.totals),
  });

  let cursorMovedTo: string | null = null;
  let viewSaved = false;
  if (run.taskId === null) return { cursorMovedTo, viewSaved };
  const stateId = `${run.personaId}:${run.taskId}`;

  if (run.kind === 'catchup') {
    // The admission facts (kind, window kind, bound) come from the run row; the pipeline reports coverage.
    const target = cursorTarget({ ...input.cursor, runKind: run.kind, windowKind: run.windowKind, upperBound: run.upperBound, status: input.status });
    const state = read.getCatchupState(run.personaId, run.taskId);
    if (target !== null && state && (state.lastCatchupAt === null || target > state.lastCatchupAt)) {
      write.updateCatchupState(run.personaId, run.taskId, { window_start: target, last_catchup_at: target });
      tx.audit('catchup_state', stateId, 'cursor', { windowStart: state.windowStart, lastCatchupAt: state.lastCatchupAt }, { windowStart: target, lastCatchupAt: target });
      cursorMovedTo = target;
    }
    // Only the newest catch-up for persona × task saves its view; a superseded or aborted one never does.
    if (input.view && input.status !== 'superseded' && input.status !== 'aborted' && state && !read.newerCatchupExists(run)) {
      const view: SavedView = {
        runId: run.id,
        status: input.status,
        cardIds: input.view.cardIds,
        pinnedAssessmentIds: input.view.pinnedAssessmentIds,
        ...(input.view.droppedExplanations?.length ? { droppedExplanations: input.view.droppedExplanations } : {}),
        window: { since: run.since, until: run.upperBound, kind: run.windowKind },
        coverage: input.coverage,
        updatedAt: tx.now,
        partialReasons: input.status === 'partial' ? [...new Set(input.partialReasons)] : [],
      };
      write.saveView(run.personaId, run.taskId, run.id, view);
      tx.audit('catchup_state', stateId, 'view', { lastRunId: state.lastRunId }, { lastRunId: run.id });
      viewSaved = true;
    }
  }

  if (run.kind === 'explain' && input.explainPin) {
    // Only while the catch-up the retry came from is still the displayed one (OV-8, K-13).
    const pin = input.explainPin;
    const state = read.getCatchupState(run.personaId, run.taskId);
    const view = state?.lastView;
    const index = view?.cardIds.indexOf(pin.cardId) ?? -1;
    if (state && view && state.lastRunId === pin.catchupRunId && index >= 0) {
      const pinned = [...view.pinnedAssessmentIds];
      pinned[index] = pin.assessmentId;
      write.saveView(run.personaId, run.taskId, pin.catchupRunId, { ...view, pinnedAssessmentIds: pinned, droppedExplanations: (view.droppedExplanations ?? []).filter((id) => id !== view.pinnedAssessmentIds[index]) });
      tx.audit('catchup_state', stateId, 'explain_pin', { cardId: pin.cardId }, { cardId: pin.cardId, assessmentId: pin.assessmentId });
      viewSaved = true;
    }
  }
  return { cursorMovedTo, viewSaved };
}
