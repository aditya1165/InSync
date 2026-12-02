// The human-controlled fields of each undoable entity, as written to audit_event.before_json and
// after_json. Undo-latest restores exactly these fields from the before-snapshot (design §9 item 6);
// AI-owned fields (ai_*, current_version_id, assessments) are never part of a snapshot (V-21).
import type { HumanStatus, LinkOrigin, LinkState, ReviewItemState, ReviewOutcome } from '#shared/enums.ts';

export interface ReviewItemSnapshot {
  readonly state: ReviewItemState;
  readonly outcome: ReviewOutcome | null;
  readonly snoozeUntil: string | null;
  readonly reviewedAssessmentId: number | null;
  readonly updatedSinceReview: boolean;
}

export interface LinkSnapshot {
  readonly state: LinkState;
  readonly origin: LinkOrigin;
  readonly decisionVersionId: number;
  readonly decidedBy: string | null;
  readonly decidedAt: string | null;
  readonly rejectedAtHeadSha: string | null;
}

export interface DecisionSnapshot {
  readonly humanStatus: HumanStatus | null;
  readonly humanVersionId: number | null;
  readonly humanBy: string | null;
  readonly humanAt: string | null;
  readonly supersededBy: string | null;
  /** A reaffirm records the non-material version it created (UD-28); undo leaves that row in place. */
  readonly createdVersionId?: number;
}

export interface MappingSnapshot {
  readonly name: string;
  readonly paths: readonly string[];
  readonly endpoints: ReadonlyArray<{ readonly method: string; readonly pathTemplate: string; readonly responseIdentifiers: readonly string[] }>;
  readonly taskIds: readonly number[];
  readonly mappingStatus: 'not_verified' | 'verified';
  readonly verifiedBy: string | null;
  readonly verifiedAt: string | null;
  readonly verifiedVersion: number | null;
  readonly removedAt: string | null;
}

/** What undoing an event restores: an open state (Needs review, Suggested, Candidate) or a resolved one (V1-C). */
export function restoresOf(entityType: string, before: unknown): 'open' | 'resolved' {
  if (before === null || before === undefined) return 'open';
  switch (entityType) {
    case 'review_item':
      return (before as ReviewItemSnapshot).state === 'resolved' ? 'resolved' : 'open';
    case 'pr_link': {
      const s = (before as LinkSnapshot).state;
      return s === 'suggested' || s === 'not_suggested' ? 'open' : 'resolved';
    }
    case 'decision':
      return (before as DecisionSnapshot).humanStatus === null ? 'open' : 'resolved';
    default:
      return 'open';
  }
}
