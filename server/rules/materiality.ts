// Whether a new reading of a thread materially changes the decision (design §4 decision_version,
// R2-1, V3): the proposition, the status or the evidence set. Pure. WP2 implements; WP0 fixes the signature.
import type { AiStatus, EvidenceRole } from '#shared/enums.ts';

export interface ReadingFacts {
  readonly summary: string;
  readonly aiStatus: AiStatus;
  readonly evidence: ReadonlyArray<{ readonly ts: string; readonly role: EvidenceRole; readonly digest: string }>;
}

/**
 * Material: the summary (whitespace-normalized), the AI status, or the evidence set (message ts and role)
 * differs. Digests are not part of it: an edit that leaves the reading the same is "Changed since
 * analysis" (decisionFlags), not a new version.
 */
export function isMaterialChange(previous: ReadingFacts, next: ReadingFacts): boolean {
  const summary = (s: string) => s.trim().replace(/\s+/g, ' ');
  if (summary(previous.summary) !== summary(next.summary)) return true;
  if (previous.aiStatus !== next.aiStatus) return true;
  const set = (r: ReadingFacts) => new Set(r.evidence.map((e) => `${e.ts}\u0000${e.role}`));
  const a = set(previous);
  const b = set(next);
  return a.size !== b.size || [...a].some((k) => !b.has(k));
}
