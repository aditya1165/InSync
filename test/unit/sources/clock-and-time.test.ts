// The real and fake clocks (plan §8 step 8) and Slack ts ↔ ISO conversion.
import { describe, expect, it } from 'vitest';
import { createFakeClock, realClock } from '../../../server/sources/clock.ts';
import { addDays, compareSlackTs, isoToSlackTs, slackTsToIso } from '../../../server/sources/slackTime.ts';

describe('realClock', () => {
  it('returns the current time as ISO-8601 UTC', () => {
    const before = Date.now();
    const now = realClock.now();
    const after = Date.now();
    expect(now).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    expect(Date.parse(now)).toBeGreaterThanOrEqual(before);
    expect(Date.parse(now)).toBeLessThanOrEqual(after);
  });
});

describe('createFakeClock', () => {
  it('only moves when a test moves it', () => {
    const clock = createFakeClock('2026-03-01T12:00:00.000Z');
    expect(clock.now()).toBe('2026-03-01T12:00:00.000Z');
    expect(clock.now()).toBe('2026-03-01T12:00:00.000Z');
    clock.advance(1500);
    expect(clock.now()).toBe('2026-03-01T12:00:01.500Z');
    clock.set('2026-04-01T00:00:00.000Z');
    expect(clock.now()).toBe('2026-04-01T00:00:00.000Z');
  });

  it('refuses an invalid time and a negative advance', () => {
    expect(() => createFakeClock('yesterday')).toThrow();
    const clock = createFakeClock('2026-03-01T12:00:00.000Z');
    expect(() => clock.set('not a date')).toThrow();
    expect(() => clock.advance(-1)).toThrow();
    expect(clock.now()).toBe('2026-03-01T12:00:00.000Z');
  });
});

describe('Slack ts', () => {
  it('converts ISO to ts and back', () => {
    const seconds = Date.parse('2026-03-01T12:00:00.000Z') / 1000;
    expect(isoToSlackTs('2026-03-01T12:00:00.123Z')).toBe(`${seconds}.123000`);
    expect(slackTsToIso(`${seconds}.123000`)).toBe('2026-03-01T12:00:00.123Z');
    expect(slackTsToIso(`${seconds}.000100`)).toBe('2026-03-01T12:00:00.000Z');
  });

  it('orders by seconds, then by the six-digit suffix', () => {
    expect(compareSlackTs('1772366400.000100', '1772366400.000200')).toBeLessThan(0);
    expect(compareSlackTs('1772366401.000000', '1772366400.999999')).toBeGreaterThan(0);
    expect(compareSlackTs('1772366400.000100', '1772366400.000100')).toBe(0);
  });

  it('moves an ISO time by days', () => {
    expect(addDays('2026-03-15T12:00:00.000Z', -14)).toBe('2026-03-01T12:00:00.000Z');
    expect(addDays('2026-03-01T12:00:00.000Z', 30)).toBe('2026-03-31T12:00:00.000Z');
  });
});
