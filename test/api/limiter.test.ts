// The attempt limiter: refused attempts leave no per-IP entry and do not count (design §11).
import { describe, expect, it } from 'vitest';
import { createAttemptLimiter } from '../../server/http/limiter.ts';

describe('attempt limiter', () => {
  const clock = { t: Date.parse('2026-12-01T00:00:00Z'), now() { return new Date(this.t).toISOString(); } };

  it('a request the global cap refuses creates no per-IP entry, and the window restores both caps', () => {
    const l = createAttemptLimiter(clock, { global: 2, perIp: 5 });
    expect(l.admit('a')).toBe(true);
    expect(l.admit('b')).toBe(true);
    for (let i = 0; i < 1000; i++) expect(l.admit(`flood-${i}`)).toBe(false);
    expect(l.size()).toBe(2);
    clock.t += 60_000;
    expect(l.admit('flood-1')).toBe(true);
    expect(l.size()).toBe(1);
  });
});
