// The real clock and the fake clock (design §3: sources/ owns the clock). Times are ISO-8601 UTC.
// The fake clock only moves when a test moves it (fixture-control interface, plan §6 step 6).
import type { FakeClock } from './fixture/control.ts';
import type { ClockPort } from './ports.ts';

export const realClock: ClockPort = {
  now: () => new Date().toISOString(),
};

function parseIso(iso: string): number {
  const value = Date.parse(iso);
  if (Number.isNaN(value)) throw new TypeError(`fake clock: not an ISO time: ${iso}`);
  return value;
}

export function createFakeClock(startIso: string): FakeClock {
  let current = parseIso(startIso);
  return {
    now: () => new Date(current).toISOString(),
    set(iso: string) {
      current = parseIso(iso);
    },
    advance(ms: number) {
      if (!Number.isFinite(ms) || ms < 0) throw new RangeError(`fake clock: can only move forward, got ${ms} ms`);
      current += ms;
    },
  };
}
