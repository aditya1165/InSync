// allowedActions(itemType, state, availability, flags): the actions an item offers, each enabled or
// disabled with its reason (C10; design §9 item 9; DR3-8, DR4-3; V1-C, X9). Pure. Item DTOs and every
// resolving command use it with the availability from rules/availability (WP2), so API and UI agree.
import type { ActionState } from '#shared/dto/common.ts';
import { HUMAN_STATUSES } from '#shared/enums.ts';
import { SM1 } from './sm1-decision.ts';
import { SM2 } from './sm2-link.ts';
import { SM4 } from './sm4-review-item.ts';
import { SM5 } from './sm5-mapping.ts';
import { nextState } from './types.ts';
import type {
  Availability,
  DecisionSmState,
  DisabledReason,
  HumanStatus,
  ItemAction,
  MappingSmState,
  ReviewItemState,
  VisibleLinkState,
} from '#shared/enums.ts';

/** What undo-latest would restore: an open state (Needs review, Suggested, Candidate) or a resolved one. */
export interface UndoInfo {
  readonly restores: 'open' | 'resolved';
}

export type AllowedActionsInput =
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

const REMIND_OPTIONS = ['in_1_hour', 'tomorrow_0900'] as const;
const CANDIDATE_OPTIONS = ['confirmed', 'unresolved', 'not_a_decision'] as const;

const enabled = (action: ItemAction, options: ActionState['options'] = null): ActionState => ({ action, enabled: true, reason: null, options });

/** Unavailable evidence disables with "Evidence unavailable: retry first"; expired with "Checking evidence…" (DR4-3). */
function blockedReason(availability: Availability): DisabledReason | null {
  return availability === 'unavailable' ? 'evidence_unavailable' : availability === 'expired' ? 'checking_evidence' : null;
}

/** A resolving action: disabled while evidence is unavailable or expired (design §9 item 9, INV-26). */
function resolving(action: ItemAction, availability: Availability, options: ActionState['options'] = null): ActionState {
  const reason = blockedReason(availability);
  return { action, enabled: reason === null, reason, options };
}

/**
 * Undo is offered only when there is a human event to undo and the item's state machine has an undo
 * row from this state (so API and UI agree, C10). It stays enabled when it returns the item to Needs
 * review or Suggested; otherwise it waits for evidence (V1-C).
 */
function undo(info: UndoInfo | null, smAllowsUndo: boolean, availability: Availability): ActionState[] {
  if (info === null || !smAllowsUndo) return [];
  return [info.restores === 'open' ? enabled('undo') : resolving('undo', availability)];
}

/** Retry evidence whenever evidence isn't available (FR-RV-06). */
function retryEvidence(availability: Availability): ActionState[] {
  return availability === 'available' ? [] : [enabled('retry_evidence')];
}

/**
 * SM-1 Set status options for the version shown. A materially newer version is a Candidate (OV6-9).
 * While "Changed since analysis", the current status is offered again: re-confirm (V3) or reaffirm
 * (UD-28). Options follow HUMAN_STATUSES order.
 */
function setStatusOptions(state: DecisionSmState, materialPending: boolean, changedSinceAnalysis: boolean): HumanStatus[] {
  if (materialPending || state === 'candidate') return [...CANDIDATE_OPTIONS];
  const next: Record<Exclude<DecisionSmState, 'candidate'>, HumanStatus[]> = {
    confirmed: ['superseded'],
    unresolved: ['confirmed'],
    not_a_decision: [],
    superseded: [],
  };
  const options = new Set<HumanStatus>(next[state]);
  if (changedSinceAnalysis) options.add(state);
  return HUMAN_STATUSES.filter((s) => options.has(s));
}

export function allowedActions(input: AllowedActionsInput): ActionState[] {
  const { availability } = input;
  switch (input.itemType) {
    case 'impact': {
      const actions: ActionState[] = [];
      if (input.state === 'needs_review') {
        actions.push(
          resolving('confirm', availability),
          resolving('not_relevant', availability),
          enabled('remind_later', [...REMIND_OPTIONS]),
          resolving('dismiss', availability),
        );
      }
      if (input.state === 'resolved') actions.push(enabled('reopen'));
      if (input.flags.analysisRetryable) actions.push(enabled('retry_analysis'));
      return [...actions, ...retryEvidence(availability), ...undo(input.flags.undo, nextState(SM4, input.state, 'undo', 'persona') !== null, availability)];
    }
    case 'link': {
      const { decisionChanged, prChangedSinceRejected } = input.flags;
      const reviewable =
        input.state === 'suggested' ||
        (input.state === 'confirmed' && decisionChanged) ||
        (input.state === 'rejected' && (decisionChanged || prChangedSinceRejected));
      const actions = reviewable ? [resolving('confirm_link', availability), resolving('reject_link', availability)] : [];
      return [...actions, ...retryEvidence(availability), ...undo(input.flags.undo, nextState(SM2, input.state, 'undo', 'member') !== null, availability)];
    }
    case 'decision': {
      const options = setStatusOptions(input.state, input.flags.materialPending, input.flags.changedSinceAnalysis);
      const actions = options.length > 0 ? [resolving('set_status', availability, options)] : [];
      return [...actions, ...retryEvidence(availability), ...undo(input.flags.undo, nextState(SM1, input.state, 'undo', 'member') !== null, availability)];
    }
    case 'mapping': {
      // Mapping actions are not resolving actions; a head that can't be inspected changes none (V-25).
      const byState: Record<MappingSmState, ItemAction[]> = {
        not_verified: ['edit_mapping', 'verify_mapping', 'remove_mapping'],
        verified: ['edit_mapping', 'unverify_mapping', 'remove_mapping'],
        outdated: ['edit_mapping', 'remove_mapping'],
        removed: [],
      };
      const actions = byState[input.state].map((a) => enabled(a));
      const undoActions = input.flags.undo && nextState(SM5, input.state, 'undo', 'member') !== null ? [enabled('undo')] : [];
      return [...actions, ...(input.state === 'removed' ? [] : retryEvidence(availability)), ...undoActions];
    }
  }
}
