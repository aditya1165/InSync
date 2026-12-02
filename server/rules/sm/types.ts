// State-machine tables as data (RA §4 SM-1…SM-6 as amended by UD-19, UD-21, UD-23, UD-25 and design
// OV6-9, W4, X2, K3, V1-B). Pure: no I/O. Commands and queries use them; allowedActions() derives the
// actions an item offers from them.

/** RA §4 actors: a team member (shared items), the persona (their own review items), or the system. */
export type Actor = 'member' | 'persona' | 'system';

export interface Transition<S extends string, E extends string, G extends string = never> {
  /** null: the row is created by this event. */
  readonly from: S | null;
  readonly event: E;
  readonly actor: Actor;
  /** 'previous': undo restores the state before the latest human event (D10). */
  readonly to: S | 'previous';
  /** A condition on derived flags that must hold (e.g. a materially newer pending version). */
  readonly guard?: G;
  /** Where the row comes from. */
  readonly source: string;
}

export interface StateMachine<S extends string, E extends string, G extends string = never> {
  readonly id: 'SM-1' | 'SM-2' | 'SM-3' | 'SM-4' | 'SM-5' | 'SM-6';
  readonly states: readonly S[];
  readonly events: readonly E[];
  readonly guards: readonly G[];
  readonly transitions: readonly Transition<S, E, G>[];
}

/**
 * The target state for (from, event, actor) when the guards in `holding` permit it, or null when the
 * table forbids the transition. Unguarded rows win over guarded ones for the same (from, event, actor).
 */
export function nextState<S extends string, E extends string, G extends string>(
  sm: StateMachine<S, E, G>,
  from: S | null,
  event: E,
  actor: Actor,
  holding: ReadonlySet<G> = new Set(),
): S | 'previous' | null {
  const rows = sm.transitions.filter((t) => t.from === from && t.event === event && t.actor === actor);
  const unguarded = rows.find((t) => t.guard === undefined);
  if (unguarded) return unguarded.to;
  const guarded = rows.find((t) => t.guard !== undefined && holding.has(t.guard));
  return guarded ? guarded.to : null;
}
