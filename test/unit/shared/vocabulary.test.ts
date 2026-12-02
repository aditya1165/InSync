// The vocabulary (NFR-TR-03, INV-15): every design §13.1–§13.3 string, the DR4 copy and NFR-TR-03's terms
// are present exactly once, with typed placeholders (<task> in the design is {task} here). A leading
// ✓, ⚠ or ? in the design's copy is the entry's icon, not its text.
import { describe, expect, it } from 'vitest';
import { AI_STATUSES } from '#shared/enums.ts';
import { VOCABULARY, VOCABULARY_KEYS, formatLabel, label, labelRefSchema, placeholdersOf } from '#shared/vocabulary.ts';

const DESIGN_STRINGS = [
  // §13.3 Catch-up, no task picked / run / no mapping / PR-state label / AI budget
  'Pick one of your tasks to see what changed since {date}.',
  'No tasks assigned to {persona} in {repo}.',
  'See all updates',
  'No changes affect {task} since {date}.',
  'See all updates ({count})',
  "Catch-up couldn't finish. Showing all updates without AI.",
  'Catch-up interrupted.',
  'Retry',
  'Updated {time}',
  'Slack coverage: threads since {date}',
  'known decision threads refreshed: {refreshed} of {total}',
  'Explanation not shown: newer data arrived. Refresh to update.',
  'Limited task context: this task has no mapped components.',
  'Add a mapping',
  'May affect · PR open/draft',
  'Affects main · merged',
  'Closed · not merged',
  'Merged into {branch} · not main',
  'AI analysis is paused for today. Rule facts and All updates still work.',
  // §13.3 Decisions & links, decision detail, linked PR row
  'No decisions found yet. Scan discussions to look for decisions in {channels}.',
  'Scan discussions',
  "Slack couldn't be reached.",
  "Some channels couldn't be read: {channels}",
  'New since confirmed',
  'New since reviewed',
  'Confirmed reading',
  'Confirmed by {name} · {date}',
  'The thread changed after {name} confirmed it. Review the new reading.',
  'New AI reading · not verified',
  'Set status for the new reading',
  'Marked unresolved by {name} · {date}',
  'The thread changed after {name} reviewed it. Review the new reading.',
  'Changed since analysis',
  'Changed since confirmed',
  'Changed since reviewed',
  'Deleted in Slack',
  'Decision changed since confirmed: check this link',
  'Confirmed for the earlier reading',
  'Rejected for the earlier reading',
  'Decision changed since this link was decided',
  'PR changed since this link was rejected',
  // §13.3 Review queue, evidence panel, any save
  'Nothing needs review.',
  'Checking evidence…',
  'Evidence unavailable',
  'Retry evidence',
  'Evidence unavailable: retry first',
  'Remind later',
  'Open original (needs access)',
  'Changed since analysis: check it again before confirming.',
  '{name} changed this at {time}. Reloaded.',
  'This session was reset by the facilitator. Pick a persona to continue.',
  "Couldn't save.",
  'Confirmed by you',
  'Undo',
  // §13.1 (D1, D6, D9, DR3-1…DR3-6, DR4-1…DR4-5)
  "You're caught up on {task}",
  'Next task',
  'Check response fields',
  'open diff',
  "Couldn't check the evidence. Retry evidence is available.",
  'Confirmed · {name}, {date}',
  'Marked unresolved · {name}, {date}',
  'Needs review',
  'Resolved',
  'All {count}',
  'Impacts {count}',
  'Links {count}',
  'Decisions {count}',
  'Some results may be incomplete:',
  "Slack couldn't be reached. GitHub results are shown.",
  "GitHub couldn't be reached. Slack results are shown.",
  'Slack history was too long to read in one catch-up. Refresh continues where it stopped.',
  'Newer results arrived during this catch-up.',
  'Nothing is skipped: your next catch-up starts from {date}.',
  'Refresh',
  "This thread changed while you were reading. Your status wasn't saved. Review the new reading below.",
  'Marked not a decision by {name} · {date}',
  'Marked superseded by {decision} by {name} · {date}',
  "This decision, its Slack thread or this PR changed while you were reading. Your choice wasn't saved. Review the link below.",
  "A newer catch-up updated this card. Your review wasn't saved. Check the card below.",
  'This Slack thread was deleted. CAAC keeps only the stored readings below.',
  'Marked unresolved',
  'Marked not a decision',
  'Marked superseded by {decision}',
  // NFR-TR-03 and the other quoted design copy
  'AI suggestion · not a verified fact',
  'AI-inferred',
  'Possible match — not verified',
  'Not a confirmed connection',
  'Impact uncertain',
  'Relevance uncertain',
  'Limited task context',
  'Dependency not verified',
  'AI-inferred: Agreed, not verified',
  'Changed since confirmed — needs review',
  'Changed since reviewed — needs review',
  '{count} more possible links not checked yet',
  'No linked discussion found in scanned threads',
  'Superseded by {decision}',
  'removed {old}, added {new} (possible rename)',
  'the contract references an external file',
  'signals disagree',
  'Drafting explanation…',
  // the approved mockups (§13 table)
  "You weren't in this thread",
  'No code is modified automatically',
  '1 hour',
  'Tomorrow 9:00',
  'Review history',
  'Undo last action',
  'Confirm link',
  'Reject',
  'Set status',
  'Suggested links',
  'Evidence',
  'Why this matters',
  'Discussion',
  'Next actions',
];

const texts = Object.values(VOCABULARY).map((e) => e.text);

describe('vocabulary', () => {
  it.each(DESIGN_STRINGS)('contains %j exactly once', (s) => {
    expect(texts.filter((t) => t === s)).toHaveLength(1);
  });

  it('has no duplicate texts', () => {
    const dupes = texts.filter((t, i) => texts.indexOf(t) !== i);
    expect(dupes).toEqual([]);
  });

  it('gives every entry a source, a variant and, for chips, an icon (DR4-5)', () => {
    for (const key of VOCABULARY_KEYS) {
      const entry = VOCABULARY[key];
      expect(entry.source.length, key).toBeGreaterThan(0);
      if (['warning', 'neutral', 'ok', 'danger'].includes(entry.variant)) expect(entry.icon, key).not.toBeNull();
      if (entry.variant === 'tag') expect(entry.icon, key).toBeNull();
    }
  });

  it('uses the warning variant only for the three DR4-5 families', () => {
    const warnings = VOCABULARY_KEYS.filter((k) => VOCABULARY[k].variant === 'warning').map((k) => VOCABULARY[k].text);
    for (const t of warnings) {
      expect(/^Changed since (confirmed|reviewed|analysis)|^Decision changed since this link was decided$|^PR changed since this link was rejected$/.test(t), t).toBe(true);
    }
  });

  it('never says "confirmed" in an AI reading (INV-02)', () => {
    for (const key of VOCABULARY_KEYS.filter((k) => k.startsWith('ai.'))) {
      expect(VOCABULARY[key].text.toLowerCase(), key).not.toContain('confirm');
    }
    expect(AI_STATUSES as readonly string[]).not.toContain('confirmed');
  });

  it('never puts a scenario channel name in a template (plan §2.5)', () => {
    for (const t of texts) expect(t).not.toMatch(/#[a-z]/);
  });

  it('types placeholders: label() needs them, labelRefSchema checks them, formatLabel fills them', () => {
    const ref = label('catchup.empty', { task: 'Task 1', date: 'Nov 28' });
    expect(labelRefSchema.safeParse(ref).success).toBe(true);
    expect(formatLabel(ref)).toBe('No changes affect Task 1 since Nov 28.');
    expect(labelRefSchema.safeParse({ key: 'catchup.empty', params: { task: 'x' } }).success).toBe(false);
    expect(labelRefSchema.safeParse({ key: 'action.undo', params: { extra: 'x' } }).success).toBe(false);
    expect(() => formatLabel({ key: 'catchup.empty', params: { task: 'x' } })).toThrow(/date/);
    expect(placeholdersOf('{a} and {b} and {a}')).toEqual(['a', 'b']);
  });
});
