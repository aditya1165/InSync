// Impact review actions (SM-4; design §8; OV6-4, FR-RV-04/05/09, design §9 item 7).
import type { RemindPreset } from '#shared/enums.ts';
import { deriveImpact } from '../../store/itemState.ts';
import type { ReviewItemSnapshot } from '../../store/snapshots.ts';
import { checkVersion, currentOf, fail, requireAction, type Tx } from '../core.ts';
import { applyReviewItem, reviewItemSnapshot } from '../entities.ts';

export interface ReviewItemActionInput {
  readonly itemId: number;
  readonly action: 'confirm' | 'not_relevant' | 'remind_later' | 'dismiss' | 'reopen';
  readonly assessmentId: number;
  readonly remind: { preset: RemindPreset; timeZone: string | null } | null;
  readonly expectedVersion: number;
}

const OUTCOME = { confirm: 'confirmed', not_relevant: 'not_relevant', dismiss: 'dismissed' } as const;

export function reviewItemAction(tx: Tx, input: ReviewItemActionInput): { version: number } {
  const item = tx.read.getReviewItem(input.itemId);
  // Personal objects are scoped to the session persona: another persona's item doesn't exist (R2-11).
  if (!item || item.personaId !== tx.actor) fail('NOT_FOUND', `No review item ${input.itemId}.`);
  if (input.assessmentId !== item.currentAssessmentId) {
    fail('CHANGED', 'A newer catch-up updated this card.', currentOf(tx, 'review_item', String(item.id), item.version, { ...reviewItemSnapshot(item), currentAssessmentId: item.currentAssessmentId }));
  }
  checkVersion(tx, 'review_item', String(item.id), item.version, input.expectedVersion, reviewItemSnapshot(item));
  if (input.action === 'remind_later' && input.remind === null) fail('VALIDATION', 'Remind later needs a preset.');
  const state = deriveImpact(tx.derive, item);
  requireAction(state.allowedActions(tx.actor), input.action, input.action === 'remind_later' ? input.remind!.preset : undefined);

  const before = reviewItemSnapshot(item);
  let after: ReviewItemSnapshot;
  switch (input.action) {
    case 'confirm':
    case 'not_relevant':
    case 'dismiss':
      after = { state: 'resolved', outcome: OUTCOME[input.action], snoozeUntil: null, reviewedAssessmentId: item.currentAssessmentId, updatedSinceReview: false };
      break;
    case 'remind_later':
      after = { ...before, state: 'snoozed', outcome: null, snoozeUntil: remindAt(tx.now, input.remind!.preset, input.remind!.timeZone) };
      break;
    case 'reopen':
      after = { ...before, state: 'needs_review', outcome: null, snoozeUntil: null };
      break;
  }
  const version = applyReviewItem(tx, item.id, after);
  tx.audit('review_item', String(item.id), input.action, before, after);
  return { version };
}

/** "1 hour", or "Tomorrow 9:00" in the browser's time zone sent with the request (design §9 item 7). */
export function remindAt(now: string, preset: RemindPreset, timeZone: string | null): string {
  if (preset === 'in_1_hour') return new Date(Date.parse(now) + 3_600_000).toISOString();
  if (timeZone === null) fail('VALIDATION', 'Tomorrow 9:00 needs the browser time zone.');
  try {
    const today = localParts(Date.parse(now), timeZone);
    const next = new Date(Date.UTC(today.year, today.month - 1, today.day + 1));
    return zonedToUtc(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate(), 9, 0, timeZone);
  } catch (err) {
    if (err instanceof RangeError) fail('VALIDATION', `Unknown time zone ${timeZone}.`);
    throw err;
  }
}

function localParts(utcMs: number, timeZone: string) {
  const f = new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const p = Object.fromEntries(f.formatToParts(new Date(utcMs)).map((x) => [x.type, Number(x.value)]));
  return { year: p.year!, month: p.month!, day: p.day!, hour: p.hour!, minute: p.minute!, second: p.second! };
}

function offsetMinutes(utcMs: number, timeZone: string): number {
  const p = localParts(utcMs, timeZone);
  return (Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(utcMs / 1000) * 1000) / 60_000;
}

function zonedToUtc(year: number, month: number, day: number, hour: number, minute: number, timeZone: string): string {
  const guess = Date.UTC(year, month - 1, day, hour, minute);
  const first = guess - offsetMinutes(guess, timeZone) * 60_000;
  // Across a DST change the offset at the result wins.
  return new Date(guess - offsetMinutes(first, timeZone) * 60_000).toISOString();
}
