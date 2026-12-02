// The fixture-control interface (plan §6 step 6), used by WP1's fixture adapters, WP3's fixture provider
// and WP7's golden harness: timeline mutations, fault injection, barriers, call counters and a fake
// clock. Test-only scenario changes go through it; nothing live is ever recorded (R2-13).
// WP1 implements it; this file fixes its shape.
import type { PrState } from '#shared/enums.ts';
import type { FixtureMessageRef } from '#shared/fixtures/time.ts';
import type { GitHubErrorKind, SlackErrorKind } from '../ports.ts';

export type PortName = 'github' | 'slack' | 'llm';

/** A fake clock: the time only moves when a test moves it. */
export interface FakeClock {
  now(): string;
  set(iso: string): void;
  advance(ms: number): void;
}

export interface TimelineControl {
  postMessage(input: { channelId: string; id: FixtureMessageRef; user: string; text: string; threadRoot: FixtureMessageRef | null }): void;
  /** Edits keep the ts (E-1 step 2; the reason for per-message digests, V3). */
  editMessage(input: { channelId: string; id: FixtureMessageRef; text: string }): void;
  deleteMessage(input: { channelId: string; id: FixtureMessageRef }): void;
  addReaction(input: { channelId: string; id: FixtureMessageRef; name: string; user: string }): void;
  removeReaction(input: { channelId: string; id: FixtureMessageRef; name: string; user: string }): void;
  /** A push: new head SHA and head file contents; patches are regenerated (force-push included). */
  pushPr(input: { number: number; headFiles: ReadonlyArray<{ path: string; content: string }> }): void;
  editPrBody(input: { number: number; title?: string; body: string }): void;
  /** Merge into `into` (the default branch, or a release branch for X8), keeping the head. */
  mergePr(input: { number: number; into: string; mode: 'merge' | 'squash' | 'rebase' }): void;
  setPrState(input: { number: number; state: PrState }): void;
  /** Change a file on the default branch (a component edit, or a base-branch change after the fork). */
  changeDefaultBranchFile(input: { path: string; content: string | null }): void;
}

/** What a fault matches. Omitted fields match anything. */
export interface FaultMatch {
  readonly port: PortName;
  readonly method?: string;
  readonly channelId?: string;
  readonly rootTs?: string;
  readonly prNumber?: number;
}

export type FaultError =
  | { readonly port: 'slack'; readonly kind: SlackErrorKind; readonly code: string }
  | { readonly port: 'github'; readonly kind: GitHubErrorKind; readonly code: string }
  | { readonly port: 'llm'; readonly kind: 'timeout' | 'rate_limited' | 'transient' | 'invalid_output'; readonly code: string };

export interface FaultControl {
  /** Fail matching calls; `times` null = until cleared. Returns a handle to clear this fault. */
  inject(match: FaultMatch, error: FaultError, times: number | null): { clear(): void };
  clearAll(): void;
}

/** Pause matching calls until released, to order a slow fetch after a newer one (barrier tests, INV-27). */
export interface Barrier {
  /** Resolves when a matching call is waiting at the barrier. */
  readonly reached: Promise<void>;
  /** Lets the waiting call (and later ones) continue. */
  release(): void;
}

export interface BarrierControl {
  pause(match: FaultMatch): Barrier;
}

export interface CallCounters {
  /** Calls made through a port, optionally for one method (e.g. "Confirm makes 0 source calls", §14.14). */
  count(port: PortName, method?: string): number;
  reset(): void;
}

export interface FixtureControl {
  readonly timeline: TimelineControl;
  readonly faults: FaultControl;
  readonly barriers: BarrierControl;
  readonly counters: CallCounters;
  readonly clock: FakeClock;
}
