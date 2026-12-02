// Evidence availability (design §9 item 9; W2, OV4-14, OV5-3, X9) and each item type's cited subjects
// (X-5): the unit halves of §14.62 and §14.63.
import { describe, expect, it } from 'vitest';
import { availability, type CitedSubject } from '../../../server/rules/availability.ts';
import { citedSubjects, componentSubject, prSubject, threadSubject } from '../../../server/rules/subjects.ts';

const NOW = '2026-11-29T12:00:00.000Z';
const TTL = 15;
const minutesAgo = (m: number) => new Date(Date.parse(NOW) - m * 60_000).toISOString();
const healthy: CitedSubject = { lastCheckedAt: minutesAgo(1), lastFailedAt: null, deletedAt: null };

describe('availability', () => {
  it('every subject fresh and healthy → available', () => {
    expect(availability([healthy, { ...healthy, lastFailedAt: minutesAgo(5) }], NOW, TTL)).toBe('available');
  });

  it('no cited subjects → available', () => {
    expect(availability([], NOW, TTL)).toBe('available');
  });

  it('a subject with no current observation → unavailable (OV5-3)', () => {
    expect(availability([healthy, null], NOW, TTL)).toBe('unavailable');
  });

  it('a failure later than the last successful check → unavailable', () => {
    expect(availability([{ lastCheckedAt: minutesAgo(5), lastFailedAt: minutesAgo(1), deletedAt: null }], NOW, TTL)).toBe('unavailable');
  });

  it('an observation never checked successfully → unavailable', () => {
    expect(availability([{ lastCheckedAt: null, lastFailedAt: null, deletedAt: null }], NOW, TTL)).toBe('unavailable');
    expect(availability([{ lastCheckedAt: null, lastFailedAt: minutesAgo(1), deletedAt: null }], NOW, TTL)).toBe('unavailable');
  });

  it('a last check older than the TTL → expired; exactly the TTL is still fresh', () => {
    expect(availability([{ ...healthy, lastCheckedAt: minutesAgo(16) }], NOW, TTL)).toBe('expired');
    expect(availability([{ ...healthy, lastCheckedAt: minutesAgo(15) }], NOW, TTL)).toBe('available');
  });

  it('unavailable wins over expired', () => {
    expect(availability([{ ...healthy, lastCheckedAt: minutesAgo(60) }, null], NOW, TTL)).toBe('unavailable');
  });

  it('a deleted subject no longer counts, whatever its fetch outcomes (X9)', () => {
    const deleted = { lastCheckedAt: minutesAgo(120), lastFailedAt: minutesAgo(1), deletedAt: minutesAgo(1) };
    expect(availability([healthy, deleted], NOW, TTL)).toBe('available');
    expect(availability([deleted], NOW, TTL)).toBe('available');
    expect(availability([deleted, { ...healthy, lastCheckedAt: minutesAgo(30) }], NOW, TTL)).toBe('expired');
  });

  it('accepts timestamps with or without milliseconds', () => {
    expect(availability([{ lastCheckedAt: '2026-11-29T11:59:00Z', lastFailedAt: '2026-11-29T11:58:59.999Z', deletedAt: null }], NOW, TTL)).toBe('available');
  });
});

describe('cited subjects per item type (design §9 item 9, X-5)', () => {
  it('builds subject IDs as the observation table keys them', () => {
    expect(threadSubject('C0000001', '1700000000.000100')).toEqual({ kind: 'slack_thread', id: 'C0000001:1700000000.000100' });
    expect(prSubject(12)).toEqual({ kind: 'pr', id: '12' });
    expect(componentSubject('profile-settings')).toEqual({ kind: 'component', id: 'profile-settings' });
  });

  it('a decision cites its thread', () => {
    expect(citedSubjects({ type: 'decision', channelId: 'C0000001', rootTs: '1700000000.000100' })).toEqual([threadSubject('C0000001', '1700000000.000100')]);
  });

  it('a link cites the decision’s thread and the PR', () => {
    expect(citedSubjects({ type: 'link', channelId: 'C0000001', rootTs: '1700000000.000100', prNumber: 12 })).toEqual([
      threadSubject('C0000001', '1700000000.000100'),
      prSubject(12),
    ]);
  });

  it('an impact cites the PR, the component files and every thread the PR references, allowlisted or not', () => {
    expect(
      citedSubjects({
        type: 'impact',
        prNumber: 3,
        componentId: 'notification-preferences',
        referencedThreads: [
          { channelId: 'C0000009', rootTs: '1700000000.000900' },
          { channelId: 'C0000009', rootTs: '1700000000.000900' },
        ],
      }),
    ).toEqual([prSubject(3), componentSubject('notification-preferences'), threadSubject('C0000009', '1700000000.000900')]);
  });

  it('S-3: an impact whose PR references a thread CAAC never reads is unavailable (§14.63, unit half)', () => {
    const subjects = citedSubjects({ type: 'impact', prNumber: 3, componentId: 'c', referencedThreads: [{ channelId: 'C0000009', rootTs: '1700000000.000900' }] });
    const observations = new Map<string, CitedSubject>([
      ['pr:3', healthy],
      ['component:c', healthy],
    ]);
    expect(availability(subjects.map((s) => observations.get(`${s.kind === 'slack_thread' ? 'thread' : s.kind}:${s.id}`) ?? null), NOW, TTL)).toBe('unavailable');
  });
});
