// Derived decision flags (design §4 `decision` notes; DR3-1, K-6, OV4-16, W4, OV5-4, UD-28). Pure.
// WP2 implements; WP0 fixes the signature.
import type { DecisionFlag, HumanStatus } from '#shared/enums.ts';

export interface DecisionFlagInput {
  readonly humanStatus: HumanStatus | null;
  /** The current version is materially newer than the one the human status binds to. */
  readonly currentIsMateriallyNewer: boolean;
  /** Cited-message digests of the version the human status binds to, or of the current version when there is none. */
  readonly boundDigests: Readonly<Record<string, string>>;
  /** The current thread observation's per-message digests; null when never observed. */
  readonly observedDigests: Readonly<Record<string, string>> | null;
}

/**
 * "Changed since confirmed" (Confirmed and materially newer), "Changed since reviewed" (another human
 * status and materially newer), "Changed since analysis" (digests differ, shown only while the current
 * version isn't materially newer).
 */
export function decisionFlags(input: DecisionFlagInput): DecisionFlag[] {
  if (input.humanStatus !== null && input.currentIsMateriallyNewer) {
    return [input.humanStatus === 'confirmed' ? 'changed_since_confirmed' : 'changed_since_reviewed'];
  }
  if (input.observedDigests === null) return [];
  const observed = input.observedDigests;
  // A cited message edited or missing from a successful read (OV6-7); new unrelated replies don't count (OV5-4).
  return Object.entries(input.boundDigests).some(([id, digest]) => observed[id] !== digest) ? ['changed_since_analysis'] : [];
}
