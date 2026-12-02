// SM-1 Decision status (shared with the team). RA §4 SM-1 + UD-19, W4 (other human statuses),
// OV6-9 (a materially newer pending version is a Candidate for Set status), V3 and UD-28 (re-confirm
// or reaffirm the status shown after an edited citation).
// Display rule: only a human-verified "Confirmed" renders as Confirmed (INV-02).
import { DECISION_SM_STATES, type DecisionSmState } from '#shared/enums.ts';
import type { StateMachine } from './types.ts';

export const SM1_EVENTS = [
  'extracted',
  'verify_confirmed',
  'verify_unresolved',
  'mark_not_a_decision',
  'mark_superseded',
  'reaffirm',
  'material_reread',
  'cited_message_edited',
  'undo',
] as const;
export type Sm1Event = (typeof SM1_EVENTS)[number];

/** `material_pending`: the current version is materially newer than the one the human status binds to. */
export const SM1_GUARDS = ['material_pending', 'changed_since_analysis'] as const;
export type Sm1Guard = (typeof SM1_GUARDS)[number];

const HUMAN: readonly DecisionSmState[] = ['confirmed', 'unresolved', 'not_a_decision', 'superseded'];

export const SM1: StateMachine<DecisionSmState, Sm1Event, Sm1Guard> = {
  id: 'SM-1',
  states: DECISION_SM_STATES,
  events: SM1_EVENTS,
  guards: SM1_GUARDS,
  transitions: [
    { from: null, event: 'extracted', actor: 'system', to: 'candidate', source: 'SM-1 row 1' },
    { from: 'candidate', event: 'verify_confirmed', actor: 'member', to: 'confirmed', source: 'SM-1' },
    { from: 'candidate', event: 'verify_unresolved', actor: 'member', to: 'unresolved', source: 'SM-1' },
    { from: 'candidate', event: 'mark_not_a_decision', actor: 'member', to: 'not_a_decision', source: 'SM-1' },
    { from: 'unresolved', event: 'verify_confirmed', actor: 'member', to: 'confirmed', source: 'SM-1 "Agreement reached, then verified"' },
    { from: 'confirmed', event: 'mark_superseded', actor: 'member', to: 'superseded', source: 'SM-1 (supersededBy required, OV4-15)' },
    // A re-read creates a new version; with no human status it simply replaces the AI reading.
    { from: 'candidate', event: 'material_reread', actor: 'system', to: 'candidate', source: 'design §4 decision_version' },
    // UD-19 / W4: a materially different re-read never changes the human status; it adds a pending version.
    ...HUMAN.map((s) => ({ from: s, event: 'material_reread' as const, actor: 'system' as const, to: s, source: s === 'confirmed' ? 'SM-1 (UD-19)' : 'W4' })),
    // An edited cited message flags "Changed since analysis"; the status stays on its version (V3).
    ...DECISION_SM_STATES.map((s) => ({ from: s, event: 'cited_message_edited' as const, actor: 'system' as const, to: s, source: 'SM-1 (UD-19); design §4 (OV5-4)' })),
    // A person re-confirms (V3, OV-4) or reaffirms (UD-28) the status they read the changed evidence
    // under: a non-material version with the fingerprints shown. Superseded keeps its DEC-y.
    ...HUMAN.map((s) => ({ from: s, event: 'reaffirm' as const, actor: 'member' as const, to: s, guard: 'changed_since_analysis' as const, source: s === 'confirmed' ? 'V3; DR3-5' : 'UD-28' })),
    // OV6-9: Set status on a materially newer pending version offers Confirmed, Unresolved and Not a
    // decision, whatever the earlier status; the earlier status stays on its version.
    ...HUMAN.flatMap((s) => [
      { from: s, event: 'verify_confirmed' as const, actor: 'member' as const, to: 'confirmed' as const, guard: 'material_pending' as const, source: 'OV6-9' },
      { from: s, event: 'verify_unresolved' as const, actor: 'member' as const, to: 'unresolved' as const, guard: 'material_pending' as const, source: 'OV6-9' },
      { from: s, event: 'mark_not_a_decision' as const, actor: 'member' as const, to: 'not_a_decision' as const, guard: 'material_pending' as const, source: 'OV6-9' },
    ]),
    ...HUMAN.map((s) => ({ from: s, event: 'undo' as const, actor: 'member' as const, to: 'previous' as const, source: 'SM-1 "any → Undo"; D10' })),
  ],
};
