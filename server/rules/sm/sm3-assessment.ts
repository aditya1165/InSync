// SM-3 Impact assessment, one per PR × component × fact key (UD-9). OV4-9: a prompt or model change
// regenerates only the explanation; OV5-13: a failed assessment is never reused, Retry regenerates it.
import { ASSESSMENT_SM_STATES, type AssessmentSmState } from '#shared/enums.ts';
import type { StateMachine } from './types.ts';

export const SM3_EVENTS = ['needed', 'done', 'error_or_invalid', 'fact_key_changed', 'explanation_regenerated', 'retry'] as const;
export type Sm3Event = (typeof SM3_EVENTS)[number];

export const SM3: StateMachine<AssessmentSmState, Sm3Event> = {
  id: 'SM-3',
  states: ASSESSMENT_SM_STATES,
  events: SM3_EVENTS,
  guards: [],
  transitions: [
    { from: null, event: 'needed', actor: 'system', to: 'analyzing', source: 'SM-3' },
    { from: 'analyzing', event: 'done', actor: 'system', to: 'ready', source: 'SM-3' },
    { from: 'analyzing', event: 'error_or_invalid', actor: 'system', to: 'failed', source: 'SM-3' },
    { from: 'ready', event: 'fact_key_changed', actor: 'system', to: 'outdated', source: 'SM-3 (UD-9)' },
    { from: 'ready', event: 'explanation_regenerated', actor: 'system', to: 'ready', source: 'OV4-9' },
    { from: 'failed', event: 'retry', actor: 'persona', to: 'analyzing', source: 'OV5-13; FR-IE-06' },
    { from: 'failed', event: 'retry', actor: 'system', to: 'analyzing', source: 'OV5-13 (a catch-up regenerates a failed assessment)' },
  ],
};
