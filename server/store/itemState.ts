// Derived item state (design §9 item 9, W2, INV-26): the one place that gathers an item's cited subjects,
// flags and undo candidate and asks rules/ for availability, flags and allowedActions. Item DTOs
// (queries/) and every resolving command and Undo (commands/) call these same functions, so the API and
// the UI always agree. store/ imports no other server module, so the rule functions are passed in
// (commands/rules.ts and queries/rules.ts hand over the same rules/ functions).
import type { ActionState } from '#shared/dto/common.ts';
import type {
  Availability,
  DecisionFlag,
  DecisionSmState,
  EvidenceState,
  HumanStatus,
  LinkFlag,
  MappingSmState,
  ReviewItemState,
  VisibleLinkState,
} from '#shared/enums.ts';
import { subjectIds, type ReadRepo } from './repos/read.ts';
import type { AssessmentRow, AuditRow, ComponentRow, DecisionRow, LinkRow, ObservationRow, ReviewItemRow, VersionRow } from './rows.ts';
import { restoresOf } from './snapshots.ts';

// ── The rule functions, typed structurally (they live in rules/, which store may not import) ──────
export interface SubjectOutcome {
  readonly lastCheckedAt: string | null;
  readonly lastFailedAt: string | null;
  readonly deletedAt: string | null;
}
export type CitedSubject = SubjectOutcome | null;
export interface UndoInfo {
  readonly restores: 'open' | 'resolved';
}
export type AllowedInput =
  | {
      readonly itemType: 'impact';
      readonly state: ReviewItemState;
      readonly availability: Availability;
      readonly flags: { readonly undo: UndoInfo | null; readonly analysisRetryable: boolean };
    }
  | {
      readonly itemType: 'link';
      readonly state: VisibleLinkState;
      readonly availability: Availability;
      readonly flags: { readonly decisionChanged: boolean; readonly prChangedSinceRejected: boolean; readonly undo: UndoInfo | null };
    }
  | {
      readonly itemType: 'decision';
      readonly state: DecisionSmState;
      readonly availability: Availability;
      readonly flags: { readonly materialPending: boolean; readonly changedSinceAnalysis: boolean; readonly undo: UndoInfo | null };
    }
  | {
      readonly itemType: 'mapping';
      readonly state: MappingSmState;
      readonly availability: Availability;
      readonly flags: { readonly undo: UndoInfo | null };
    };

export interface RuleFns {
  availability(subjects: readonly CitedSubject[], now: string, ttlMinutes: number): Availability;
  decisionFlags(input: {
    readonly humanStatus: HumanStatus | null;
    readonly currentIsMateriallyNewer: boolean;
    readonly boundDigests: Readonly<Record<string, string>>;
    readonly observedDigests: Readonly<Record<string, string>> | null;
  }): DecisionFlag[];
  linkFlags(input: {
    readonly state: VisibleLinkState;
    readonly decisionChangedSinceDecided: boolean;
    readonly rejectedAtHeadSha: string | null;
    readonly currentHeadSha: string | null;
    readonly aiJudgment: { readonly onCurrentDecisionVersion: boolean; readonly judgedHeadSha: string | null; readonly scoresSuggestion: boolean } | null;
    readonly explicitReferenceWithUnrelated: boolean;
  }): LinkFlag[];
  allowedActions(input: AllowedInput): ActionState[];
}

export interface DeriveContext {
  readonly read: ReadRepo;
  readonly rules: RuleFns;
  readonly now: string;
  readonly ttlMinutes: number;
}

/** The latest undoable human event, and what undoing it restores. */
export interface UndoCandidate {
  readonly event: AuditRow;
  readonly restores: 'open' | 'resolved';
}

function undoCandidate(read: ReadRepo, entityType: string, entityId: string): UndoCandidate | null {
  const event = read.latestUndoableEvent(entityType, entityId);
  return event ? { event, restores: restoresOf(entityType, event.before) } : null;
}

/** Undo is offered to the person whose action is the latest (D10); anyone else gets 409 CONFLICT. */
function undoFor(candidate: UndoCandidate | null, viewer: string): UndoInfo | null {
  return candidate && candidate.event.actor === viewer ? { restores: candidate.restores } : null;
}

const outcome = (o: ObservationRow | null): CitedSubject =>
  o ? { lastCheckedAt: o.lastCheckedAt, lastFailedAt: o.lastFailedAt, deletedAt: o.deletedAt } : null;

function evidenceStateOf(availability: Availability, changed: boolean): EvidenceState {
  if (availability !== 'available') return availability;
  return changed ? 'changed' : 'available';
}

const digestsOf = (v: VersionRow): Record<string, string> => Object.fromEntries(v.evidence.map((e) => [e.ts, e.digest]));

// ── Decisions (SM-1) ──────────────────────────────────────────────────────────────────────────────
export interface DecisionState {
  readonly decision: DecisionRow;
  readonly current: VersionRow;
  /** The version the human status binds to; the current version when there is none. */
  readonly bound: VersionRow;
  readonly observation: ObservationRow | null;
  readonly materialPending: boolean;
  readonly flags: DecisionFlag[];
  readonly changedSinceAnalysis: boolean;
  readonly sm: DecisionSmState;
  readonly availability: Availability;
  readonly evidenceState: EvidenceState;
  readonly undo: UndoCandidate | null;
  allowedActions(viewer: string): ActionState[];
}

export function deriveDecision(ctx: DeriveContext, decision: DecisionRow): DecisionState {
  const { read, rules } = ctx;
  if (decision.currentVersionId === null) throw new Error(`${decision.id} has no current version`);
  const current = read.getVersion(decision.currentVersionId)!;
  const bound = decision.humanVersionId !== null ? read.getVersion(decision.humanVersionId)! : current;
  const observation = read.getCurrentObservation('slack_thread', subjectIds.thread(decision.channelId, decision.rootTs));
  const materialPending = decision.humanVersionId !== null && read.hasMaterialChangeBetween(decision.humanVersionId, current.id);
  const flags = rules.decisionFlags({
    humanStatus: decision.humanStatus,
    currentIsMateriallyNewer: materialPending,
    boundDigests: digestsOf(bound),
    observedDigests: observation?.messageDigests ?? null,
  });
  const changedSinceAnalysis = flags.includes('changed_since_analysis');
  const sm: DecisionSmState = decision.humanStatus === null || materialPending ? 'candidate' : decision.humanStatus;
  const availability = rules.availability([outcome(observation)], ctx.now, ctx.ttlMinutes);
  const undo = undoCandidate(read, 'decision', decision.id);
  return {
    decision,
    current,
    bound,
    observation,
    materialPending,
    flags,
    changedSinceAnalysis,
    sm,
    availability,
    evidenceState: evidenceStateOf(availability, changedSinceAnalysis),
    undo,
    allowedActions: (viewer) => {
      const flags = { materialPending, changedSinceAnalysis, undo: undoFor(undo, viewer) };
      const actions = rules.allowedActions({ itemType: 'decision', state: sm, availability, flags });
      // While a materially newer reading makes the decision a Candidate, the person's own status still
      // stands on its version and stays undoable: Undo follows the stored status (D10, V-21).
      if (sm === 'candidate' && decision.humanStatus !== null && !actions.some((a) => a.action === 'undo')) {
        actions.push(...rules.allowedActions({ itemType: 'decision', state: decision.humanStatus, availability, flags }).filter((a) => a.action === 'undo'));
      }
      return actions;
    },
  };
}

// ── Links (SM-2) ──────────────────────────────────────────────────────────────────────────────────
export interface LinkDerived {
  readonly link: LinkRow;
  readonly state: VisibleLinkState;
  readonly decision: DecisionState;
  readonly prObservation: ObservationRow | null;
  readonly decisionChanged: boolean;
  readonly currentHeadSha: string | null;
  readonly flags: LinkFlag[];
  readonly availability: Availability;
  readonly evidenceState: EvidenceState;
  readonly undo: UndoCandidate | null;
  allowedActions(viewer: string): ActionState[];
}

/** null for a hidden `not_suggested` row (K3): it never appears anywhere a person can act. */
export function deriveLink(ctx: DeriveContext, link: LinkRow, decisionState?: DecisionState): LinkDerived | null {
  if (link.state === 'not_suggested') return null;
  const { read, rules } = ctx;
  const state = link.state;
  const decision = decisionState ?? deriveDecision(ctx, read.getDecision(link.decisionId)!);
  const currentVersionId = decision.current.id;
  const decided = state === 'confirmed' || state === 'rejected' || state === 'stale';
  const decisionChanged = decided && read.hasMaterialChangeBetween(link.decisionVersionId, currentVersionId);
  const prObservation = read.getCurrentObservation('pr', subjectIds.pr(link.prNumber));
  const currentHeadSha = read.latestHeadSha(link.prNumber);
  const flags = rules.linkFlags({
    state,
    decisionChangedSinceDecided: decisionChanged,
    rejectedAtHeadSha: link.rejectedAtHeadSha,
    currentHeadSha,
    aiJudgment:
      link.aiDecisionVersionId === null
        ? null
        : { onCurrentDecisionVersion: link.aiDecisionVersionId === currentVersionId, judgedHeadSha: link.aiJudgedHeadSha, scoresSuggestion: link.aiConfidence !== null },
    // E with S = unrelated, stored with the score (CCR-3, V12).
    explicitReferenceWithUnrelated: link.signalsDisagree,
  });
  const availability = rules.availability([outcome(decision.observation), outcome(prObservation)], ctx.now, ctx.ttlMinutes);
  const undo = undoCandidate(read, 'pr_link', String(link.id));
  const flagFlags = { decisionChanged: flags.includes('decision_changed'), prChangedSinceRejected: flags.includes('pr_changed_since_rejected') };
  return {
    link,
    state,
    decision,
    prObservation,
    decisionChanged,
    currentHeadSha,
    flags,
    availability,
    evidenceState: evidenceStateOf(availability, decision.changedSinceAnalysis),
    undo,
    allowedActions: (viewer) => rules.allowedActions({ itemType: 'link', state, availability, flags: { ...flagFlags, undo: undoFor(undo, viewer) } }),
  };
}

// ── Impacts: review items (SM-4) ─────────────────────────────────────────────────────────────────
export interface ImpactState {
  readonly item: ReviewItemRow;
  readonly assessment: AssessmentRow;
  /** A snooze that has come due reads as Needs review (lazy, design §9 item 7). */
  readonly state: ReviewItemState;
  readonly prObservation: ObservationRow | null;
  readonly componentObservation: ObservationRow | null;
  readonly availability: Availability;
  readonly evidenceState: EvidenceState;
  readonly analysisRetryable: boolean;
  readonly undo: UndoCandidate | null;
  allowedActions(viewer: string): ActionState[];
}

export function effectiveItemState(item: ReviewItemRow, now: string): ReviewItemState {
  return item.state === 'snoozed' && item.snoozeUntil !== null && item.snoozeUntil <= now ? 'needs_review' : item.state;
}

/** `assessmentId` is the assessment shown (a saved view's pinned one); the item's current one by default. */
export function deriveImpact(ctx: DeriveContext, item: ReviewItemRow, assessmentId: number = item.currentAssessmentId): ImpactState {
  const { read, rules } = ctx;
  const assessment = read.getAssessment(assessmentId)!;
  const state = effectiveItemState(item, ctx.now);
  const prObservation = read.getCurrentObservation('pr', subjectIds.pr(item.prNumber));
  const componentObservation = read.getCurrentObservation('component', subjectIds.component(item.componentId));
  // An impact cites the PR, the component files and the threads the PR references (X-5).
  const referenced = (prObservation?.referencedThreads ?? []).map((t) => read.getCurrentObservation('slack_thread', subjectIds.thread(t.channelId, t.rootTs)));
  const availability = rules.availability([outcome(prObservation), outcome(componentObservation), ...referenced.map(outcome)], ctx.now, ctx.ttlMinutes);
  const analysisRetryable =
    assessment.status === 'failed' || assessment.uncertainReasons.includes('explanation_invalid') || assessment.uncertainReasons.includes('budget_paused');
  const undo = undoCandidate(read, 'review_item', String(item.id));
  return {
    item,
    assessment,
    state,
    prObservation,
    componentObservation,
    availability,
    evidenceState: evidenceStateOf(availability, false),
    analysisRetryable,
    undo,
    allowedActions: (viewer) => rules.allowedActions({ itemType: 'impact', state, availability, flags: { undo: undoFor(undo, viewer), analysisRetryable } }),
  };
}

// ── Mappings (SM-5) ──────────────────────────────────────────────────────────────────────────────
export interface MappingState {
  readonly component: ComponentRow;
  readonly sm: MappingSmState;
  /** verified_version = mapping_version and not outdated (R2-16, K-2). */
  readonly verified: boolean;
  readonly observation: ObservationRow | null;
  readonly availability: Availability;
  readonly evidenceState: EvidenceState;
  readonly undo: UndoCandidate | null;
  allowedActions(viewer: string): ActionState[];
}

export function mappingSmState(c: ComponentRow): MappingSmState {
  if (c.removedAt !== null) return 'removed';
  if (c.outdatedReason !== null) return 'outdated';
  return c.mappingStatus === 'verified' && c.verifiedVersion === c.mappingVersion ? 'verified' : 'not_verified';
}

export function deriveMapping(ctx: DeriveContext, component: ComponentRow): MappingState {
  const { read, rules } = ctx;
  const sm = mappingSmState(component);
  const observation = read.getCurrentObservation('component', subjectIds.component(component.id));
  const availability = rules.availability([outcome(observation)], ctx.now, ctx.ttlMinutes);
  const undo = undoCandidate(read, 'component', component.id);
  return {
    component,
    sm,
    verified: sm === 'verified',
    observation,
    availability,
    evidenceState: evidenceStateOf(availability, false),
    undo,
    allowedActions: (viewer) => rules.allowedActions({ itemType: 'mapping', state: sm, availability, flags: { undo: undoFor(undo, viewer) } }),
  };
}
