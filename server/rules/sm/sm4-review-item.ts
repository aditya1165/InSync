// SM-4 Review item: per persona, impacts only (FR-RV-10). The "Evidence unavailable" flag rows of RA
// SM-4 are derived from per-subject fetch outcomes, not stored (W2), so they are not transitions here.
import { REVIEW_ITEM_STATES, type ReviewItemState } from '#shared/enums.ts';
import type { StateMachine } from './types.ts';

export const SM4_EVENTS = ['created', 'confirm', 'not_relevant', 'dismiss', 'remind_later', 'time_reached', 'reopen', 'undo', 'assessment_changed'] as const;
export type Sm4Event = (typeof SM4_EVENTS)[number];

export const SM4: StateMachine<ReviewItemState, Sm4Event> = {
  id: 'SM-4',
  states: REVIEW_ITEM_STATES,
  events: SM4_EVENTS,
  guards: [],
  transitions: [
    { from: null, event: 'created', actor: 'system', to: 'needs_review', source: 'FR-RV-02' },
    { from: 'needs_review', event: 'confirm', actor: 'persona', to: 'resolved', source: 'SM-4' },
    { from: 'needs_review', event: 'not_relevant', actor: 'persona', to: 'resolved', source: 'SM-4' },
    { from: 'needs_review', event: 'dismiss', actor: 'persona', to: 'resolved', source: 'SM-4' },
    { from: 'needs_review', event: 'remind_later', actor: 'persona', to: 'snoozed', source: 'SM-4; FR-RV-09' },
    { from: 'snoozed', event: 'time_reached', actor: 'system', to: 'needs_review', source: 'SM-4 (lazy, design §9 item 7)' },
    { from: 'resolved', event: 'reopen', actor: 'persona', to: 'needs_review', source: 'SM-4; FR-RV-05' },
    { from: 'resolved', event: 'assessment_changed', actor: 'system', to: 'needs_review', source: 'SM-4 "Updated since your review" (fact-key change only, INV-23)' },
    // A new current assessment for an open item moves its pointer without changing its state.
    { from: 'needs_review', event: 'assessment_changed', actor: 'system', to: 'needs_review', source: 'design §4 review_item.current_assessment_id' },
    { from: 'snoozed', event: 'assessment_changed', actor: 'system', to: 'snoozed', source: 'design §4 review_item.current_assessment_id' },
    ...REVIEW_ITEM_STATES.map((s) => ({ from: s, event: 'undo' as const, actor: 'persona' as const, to: 'previous' as const, source: 'SM-4 "any → Undo"; D10' })),
  ],
};
