// SM-2 Decision-to-PR link (shared). RA §4 SM-2 + UD-23, K3 (hidden not_suggested), W-3 (a decided
// row's AI outcome goes to ai_* only), V5/OV4-1 (re-decide after a material version), X2 (a reworked PR
// resurfaces a rejection, still rejected), UD-29 (an explicit "unrelated" re-judgment hides a Suggested link).
import { LINK_STATES, type LinkState } from '#shared/enums.ts';
import type { StateMachine } from './types.ts';

/**
 * `judged_unrelated`: a successful judgment where judge_link says `unrelated` and the rules give no
 * suggestion (UD-29). `judged_no_suggestion`: any other no-suggestion outcome. Failed or skipped
 * judgments are not events, so they change nothing.
 */
export const SM2_EVENTS = ['scored', 'judged_no_suggestion', 'judged_unrelated', 'ai_rejudged', 'confirm', 'reject', 'pr_closed_or_decision_superseded', 'user_link', 'undo'] as const;
export type Sm2Event = (typeof SM2_EVENTS)[number];

/** `reopened`: "Decision changed since this link was decided" or "PR changed since this link was rejected". */
export const SM2_GUARDS = ['decision_changed', 'reopened'] as const;
export type Sm2Guard = (typeof SM2_GUARDS)[number];

export const SM2: StateMachine<LinkState, Sm2Event, Sm2Guard> = {
  id: 'SM-2',
  states: LINK_STATES,
  events: SM2_EVENTS,
  guards: SM2_GUARDS,
  transitions: [
    { from: null, event: 'scored', actor: 'system', to: 'suggested', source: 'SM-2 row 1' },
    { from: null, event: 'judged_no_suggestion', actor: 'system', to: 'not_suggested', source: 'K3' },
    { from: 'not_suggested', event: 'scored', actor: 'system', to: 'suggested', source: 'K3' },
    { from: 'not_suggested', event: 'judged_no_suggestion', actor: 'system', to: 'not_suggested', source: 'K3' },
    { from: null, event: 'judged_unrelated', actor: 'system', to: 'not_suggested', source: 'K3' },
    { from: 'not_suggested', event: 'judged_unrelated', actor: 'system', to: 'not_suggested', source: 'K3' },
    { from: 'suggested', event: 'scored', actor: 'system', to: 'suggested', source: 'PC §4.10 item 3 (AI upserts touch suggested rows)' },
    // UD-29: only an explicit "unrelated" takes a Suggested link out of the queue; the row is kept so a
    // later scoring judgment brings it back (K3). Any other no-suggestion outcome leaves it Suggested.
    { from: 'suggested', event: 'judged_unrelated', actor: 'system', to: 'not_suggested', source: 'UD-29' },
    { from: 'suggested', event: 'confirm', actor: 'member', to: 'confirmed', source: 'SM-2' },
    { from: 'suggested', event: 'reject', actor: 'member', to: 'rejected', source: 'SM-2' },
    { from: 'confirmed', event: 'pr_closed_or_decision_superseded', actor: 'system', to: 'stale', source: 'SM-2' },
    // W-3: every judgment of a decided pair goes into ai_* only and never changes `state`.
    { from: 'confirmed', event: 'ai_rejudged', actor: 'system', to: 'confirmed', source: 'W-3' },
    { from: 'rejected', event: 'ai_rejudged', actor: 'system', to: 'rejected', source: 'W-3, X2' },
    // V5, OV4-1: a link decided on an older version is re-decided on the version shown (rebinds).
    { from: 'confirmed', event: 'confirm', actor: 'member', to: 'confirmed', guard: 'decision_changed', source: 'V5; DR4-1' },
    { from: 'confirmed', event: 'reject', actor: 'member', to: 'rejected', guard: 'decision_changed', source: 'V5; DR4-1' },
    // X2: a resurfaced rejection stays rejected until someone acts; a new Reject updates rejected_at_head_sha.
    { from: 'rejected', event: 'confirm', actor: 'member', to: 'confirmed', guard: 'reopened', source: 'UD-23; X2; DR4-1' },
    { from: 'rejected', event: 'reject', actor: 'member', to: 'rejected', guard: 'reopened', source: 'X2' },
    { from: 'confirmed', event: 'undo', actor: 'member', to: 'suggested', source: 'SM-2 "Confirmed or Rejected → Undo → Suggested"' },
    { from: 'rejected', event: 'undo', actor: 'member', to: 'suggested', source: 'SM-2' },
    { from: null, event: 'user_link', actor: 'member', to: 'confirmed', source: 'SM-2 (Should): marked user-created' },
  ],
};
