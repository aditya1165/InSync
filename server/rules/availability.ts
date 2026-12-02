// The one evidence-availability function (design §9 item 9, W2, OV4-14, OV5-3, X9), used by item DTOs
// (queries/) and every resolving command (commands/), so API and UI agree (INV-26). Pure.
// WP2 implements; WP0 fixes the signature.
import type { Availability } from '#shared/enums.ts';

/** A cited subject's current observation fetch outcomes (source_observation columns). */
export interface SubjectOutcome {
  readonly lastCheckedAt: string | null;
  readonly lastFailedAt: string | null;
  /** Slack reports the subject deleted: it no longer counts toward availability (X9). */
  readonly deletedAt: string | null;
}

/**
 * One cited subject, or null when the subject has no current observation (never fetched; OV5-3).
 * The cited subjects per item type: a decision → its thread; a link → the decision's thread and the
 * PR; an impact → the PR, the component files and the threads the PR references (X-5).
 */
export type CitedSubject = SubjectOutcome | null;

/**
 * unavailable: a subject has no current observation, or its last failure is later than its last
 * successful check; expired: a subject's last check is older than the TTL; otherwise available.
 * Deleted subjects are ignored.
 */
export function availability(subjects: readonly CitedSubject[], now: string, ttlMinutes: number): Availability {
  const nowMs = Date.parse(now);
  // An unparseable time is never evidence of freshness.
  if (Number.isNaN(nowMs)) return 'unavailable';
  let expired = false;
  for (const subject of subjects) {
    if (subject === null) return 'unavailable';
    if (subject.deletedAt !== null) continue;
    if (subject.lastCheckedAt === null) return 'unavailable';
    const checked = Date.parse(subject.lastCheckedAt);
    if (Number.isNaN(checked)) return 'unavailable';
    if (subject.lastFailedAt !== null) {
      const failed = Date.parse(subject.lastFailedAt);
      if (Number.isNaN(failed) || failed > checked) return 'unavailable';
    }
    if (nowMs - checked > ttlMinutes * 60_000) expired = true;
  }
  return expired ? 'expired' : 'available';
}
