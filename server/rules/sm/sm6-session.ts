// SM-6 Catch-up session, and the cursor rule (RA §4 SM-6 + UD-12, UD-25; design §5 stage 7, D13,
// R2-7, V6, V1-A, W1; INV-22).
import { SESSION_SM_STATES, type RunKind, type RunStatus, type SessionSmState, type WindowKind } from '#shared/enums.ts';
import type { StateMachine } from './types.ts';

export const SM6_EVENTS = ['start', 'sources_read', 'finish_ready', 'finish_partial', 'finish_failed', 'refresh'] as const;
export type Sm6Event = (typeof SM6_EVENTS)[number];

export const SM6: StateMachine<SessionSmState, Sm6Event> = {
  id: 'SM-6',
  states: SESSION_SM_STATES,
  events: SM6_EVENTS,
  guards: [],
  transitions: [
    { from: 'idle', event: 'start', actor: 'persona', to: 'fetching', source: 'SM-6' },
    { from: 'fetching', event: 'sources_read', actor: 'system', to: 'analyzing', source: 'SM-6' },
    { from: 'fetching', event: 'finish_partial', actor: 'system', to: 'partial', source: 'SM-6 (sources failed, nothing to analyze)' },
    { from: 'fetching', event: 'finish_failed', actor: 'system', to: 'failed', source: 'SM-6' },
    { from: 'analyzing', event: 'finish_ready', actor: 'system', to: 'ready', source: 'SM-6' },
    { from: 'analyzing', event: 'finish_partial', actor: 'system', to: 'partial', source: 'SM-6' },
    { from: 'analyzing', event: 'finish_failed', actor: 'system', to: 'failed', source: 'SM-6' },
    ...(['ready', 'partial', 'failed'] as const).map((s) => ({ from: s, event: 'refresh' as const, actor: 'persona' as const, to: 'fetching' as const, source: 'SM-6 "Refresh returns it to Fetching"' })),
  ],
};

export interface CursorInput {
  readonly runKind: RunKind;
  readonly windowKind: WindowKind;
  readonly status: RunStatus;
  /** Every slice of the window was read (the coverage bound reached the run's upper bound). */
  readonly fullCoverage: boolean;
  /** Any result was discarded by compare-and-swap (V1-A). */
  readonly discarded: boolean;
  /** The run's own fixed upper bound, captured at admission. */
  readonly upperBound: string;
  /** When the run completed coverage from a continuation: the upper bound of the run that began it (W1). */
  readonly continuationStartBound: string | null;
}

/**
 * Where `last_catchup_at` (and `window_start`) move after a run, or null when they stay. Only an
 * automatic catch-up that ends Ready with full window coverage and no discarded results moves them, to
 * the covered upper bound; after a resumed catch-up, the bound of the run that began it (UD-25).
 */
export function cursorTarget(run: CursorInput): string | null {
  if (run.runKind !== 'catchup') return null;
  if (run.windowKind !== 'automatic') return null;
  if (run.status !== 'ready') return null;
  if (!run.fullCoverage || run.discarded) return null;
  return run.continuationStartBound ?? run.upperBound;
}
