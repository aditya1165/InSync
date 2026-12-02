// Fixture timestamps are relative to reset time (runbook Part E: "the fixture adapters rebase them"),
// so a fixture never goes stale and the scenario always falls inside the 14-day window. Messages are
// identified by (offsetMinutes, seq); the Slack ts is derived from the reset time.
import { z } from 'zod';

/** A fixture message identity: minutes relative to reset (negative = before) plus a 0–999 sequence. */
export const fixtureMessageRefSchema = z.strictObject({
  offsetMinutes: z.number().int(),
  seq: z.number().int().min(0).max(999),
});
export type FixtureMessageRef = z.infer<typeof fixtureMessageRefSchema>;

/** Slack ts for a fixture message: whole seconds of (reset + offset), then the sequence as microseconds. */
export function fixtureTs(resetAtIso: string, ref: FixtureMessageRef): string {
  const seconds = Math.floor(Date.parse(resetAtIso) / 1000) + ref.offsetMinutes * 60;
  return `${seconds}.${String(ref.seq).padStart(6, '0')}`;
}

/** ISO-8601 UTC time for a fixture offset. */
export function fixtureTime(resetAtIso: string, offsetMinutes: number): string {
  return new Date(Date.parse(resetAtIso) + offsetMinutes * 60_000).toISOString();
}
