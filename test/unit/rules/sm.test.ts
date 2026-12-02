// SM-1…SM-6 transition tables, exhaustively: every allowed transition and every forbidden one
// (PC §4.14; RA §4 as amended by UD-19, UD-21, UD-23, UD-25; design OV6-9, W4, X2, K3, V1-B, W-3).
// The expected rows are written out here from the RA tables, independently of server/rules/sm.
import { describe, expect, it } from 'vitest';
import {
  SM1,
  SM2,
  SM3,
  SM4,
  SM5,
  SM6,
  cursorTarget,
  nextState,
  type Actor,
  type CursorInput,
  type StateMachine,
} from '../../../server/rules/sm/index.ts';

const ACTORS: readonly Actor[] = ['member', 'persona', 'system'];

/** "from --event/actor [guard]--> to"; ∅ = created by the event. */
function parse(row: string) {
  const m = /^(\S+) --(\w+)\/(\w+)(?: \[(\w+)\])?--> (\S+)$/.exec(row.trim());
  if (!m) throw new Error(`bad row: ${row}`);
  const [, from, event, actor, guard, to] = m;
  return { from: from === '∅' ? null : from!, event: event!, actor: actor as Actor, guard: guard ?? null, to: to! };
}

function rowsOf(sm: StateMachine<string, string, string>) {
  return sm.transitions.map((t) => `${t.from ?? '∅'} --${t.event}/${t.actor}${t.guard ? ` [${t.guard}]` : ''}--> ${t.to}`).sort();
}

function subsets<T>(items: readonly T[]): T[][] {
  return items.reduce<T[][]>((acc, item) => acc.concat(acc.map((s) => [...s, item])), [[]]);
}

/** Every (from, event, actor, guards) combination agrees with the expected rows; everything else is forbidden. */
function checkExhaustively(sm: StateMachine<string, string, string>, expected: readonly string[]) {
  const rows = expected.map(parse);
  let combinations = 0;
  for (const from of [null, ...sm.states]) {
    for (const event of sm.events) {
      for (const actor of ACTORS) {
        for (const holding of subsets(sm.guards)) {
          combinations++;
          const candidates = rows.filter((r) => r.from === from && r.event === event && r.actor === actor);
          const unguarded = candidates.find((r) => r.guard === null);
          const guarded = candidates.find((r) => r.guard !== null && holding.includes(r.guard));
          const want = unguarded?.to ?? guarded?.to ?? null;
          const got = nextState(sm, from, event, actor, new Set(holding));
          expect(got, `${sm.id}: ${from ?? '∅'} --${event}/${actor} [${holding.join(',')}]`).toBe(want);
        }
      }
    }
  }
  return combinations;
}

const SM1_EXPECTED = [
  '∅ --extracted/system--> candidate',
  'candidate --verify_confirmed/member--> confirmed',
  'candidate --verify_unresolved/member--> unresolved',
  'candidate --mark_not_a_decision/member--> not_a_decision',
  'unresolved --verify_confirmed/member--> confirmed',
  'confirmed --mark_superseded/member--> superseded',
  'candidate --material_reread/system--> candidate',
  // UD-19 (Confirmed stays Confirmed with a pending version) and W4 (every other human status too)
  'confirmed --material_reread/system--> confirmed',
  'unresolved --material_reread/system--> unresolved',
  'not_a_decision --material_reread/system--> not_a_decision',
  'superseded --material_reread/system--> superseded',
  // UD-19: an edited cited message flags "Changed since analysis"; no state changes
  'candidate --cited_message_edited/system--> candidate',
  'confirmed --cited_message_edited/system--> confirmed',
  'unresolved --cited_message_edited/system--> unresolved',
  'not_a_decision --cited_message_edited/system--> not_a_decision',
  'superseded --cited_message_edited/system--> superseded',
  // V3 (re-confirm) and UD-28 (reaffirm): the same status again, only while "Changed since analysis"
  'confirmed --reaffirm/member [changed_since_analysis]--> confirmed',
  'unresolved --reaffirm/member [changed_since_analysis]--> unresolved',
  'not_a_decision --reaffirm/member [changed_since_analysis]--> not_a_decision',
  'superseded --reaffirm/member [changed_since_analysis]--> superseded',
  // OV6-9: a materially newer pending version is a Candidate for Set status
  ...['confirmed', 'unresolved', 'not_a_decision', 'superseded'].flatMap((s) => [
    `${s} --verify_confirmed/member [material_pending]--> confirmed`,
    `${s} --verify_unresolved/member [material_pending]--> unresolved`,
    `${s} --mark_not_a_decision/member [material_pending]--> not_a_decision`,
  ]),
  ...['confirmed', 'unresolved', 'not_a_decision', 'superseded'].map((s) => `${s} --undo/member--> previous`),
];

const SM2_EXPECTED = [
  '∅ --scored/system--> suggested',
  '∅ --judged_no_suggestion/system--> not_suggested',
  'not_suggested --scored/system--> suggested',
  'not_suggested --judged_no_suggestion/system--> not_suggested',
  '∅ --judged_unrelated/system--> not_suggested',
  'not_suggested --judged_unrelated/system--> not_suggested',
  // UD-29: only an explicit "unrelated" re-judgment takes a Suggested link out of the queue
  'suggested --judged_unrelated/system--> not_suggested',
  'suggested --scored/system--> suggested',
  'suggested --confirm/member--> confirmed',
  'suggested --reject/member--> rejected',
  'confirmed --pr_closed_or_decision_superseded/system--> stale',
  'confirmed --ai_rejudged/system--> confirmed',
  'rejected --ai_rejudged/system--> rejected',
  'confirmed --confirm/member [decision_changed]--> confirmed',
  'confirmed --reject/member [decision_changed]--> rejected',
  'rejected --confirm/member [reopened]--> confirmed',
  'rejected --reject/member [reopened]--> rejected',
  'confirmed --undo/member--> suggested',
  'rejected --undo/member--> suggested',
  '∅ --user_link/member--> confirmed',
];

const SM3_EXPECTED = [
  '∅ --needed/system--> analyzing',
  'analyzing --done/system--> ready',
  'analyzing --error_or_invalid/system--> failed',
  'ready --fact_key_changed/system--> outdated',
  'ready --explanation_regenerated/system--> ready',
  'failed --retry/persona--> analyzing',
  'failed --retry/system--> analyzing',
];

const SM4_EXPECTED = [
  '∅ --created/system--> needs_review',
  'needs_review --confirm/persona--> resolved',
  'needs_review --not_relevant/persona--> resolved',
  'needs_review --dismiss/persona--> resolved',
  'needs_review --remind_later/persona--> snoozed',
  'snoozed --time_reached/system--> needs_review',
  'resolved --reopen/persona--> needs_review',
  'resolved --assessment_changed/system--> needs_review',
  'needs_review --assessment_changed/system--> needs_review',
  'snoozed --assessment_changed/system--> snoozed',
  'needs_review --undo/persona--> previous',
  'snoozed --undo/persona--> previous',
  'resolved --undo/persona--> previous',
];

const SM5_EXPECTED = [
  '∅ --added/member--> not_verified',
  'not_verified --verify/member--> verified',
  'verified --unverify/member--> not_verified',
  'verified --path_missing_at_head/system--> outdated',
  'not_verified --material_edit/member--> not_verified',
  'verified --material_edit/member--> not_verified',
  'outdated --material_edit/member--> not_verified',
  'not_verified --rename/member--> not_verified',
  'verified --rename/member--> verified',
  'outdated --rename/member--> outdated',
  'not_verified --remove/member--> removed',
  'verified --remove/member--> removed',
  'outdated --remove/member--> removed',
  'not_verified --undo/member--> previous',
  'verified --undo/member--> previous',
  'outdated --undo/member--> previous',
  'removed --undo/member--> previous',
];

const SM6_EXPECTED = [
  'idle --start/persona--> fetching',
  'fetching --sources_read/system--> analyzing',
  'fetching --finish_partial/system--> partial',
  'fetching --finish_failed/system--> failed',
  'analyzing --finish_ready/system--> ready',
  'analyzing --finish_partial/system--> partial',
  'analyzing --finish_failed/system--> failed',
  'ready --refresh/persona--> fetching',
  'partial --refresh/persona--> fetching',
  'failed --refresh/persona--> fetching',
];

const MACHINES = [
  [SM1, SM1_EXPECTED],
  [SM2, SM2_EXPECTED],
  [SM3, SM3_EXPECTED],
  [SM4, SM4_EXPECTED],
  [SM5, SM5_EXPECTED],
  [SM6, SM6_EXPECTED],
] as const;

describe.each(MACHINES.map(([sm, expected]) => ({ id: sm.id, sm, expected })))('$id', ({ sm, expected }) => {
  const machine = sm as unknown as StateMachine<string, string, string>;

  it('has exactly the expected rows', () => {
    expect(rowsOf(machine)).toEqual([...expected].map((r) => r.trim()).sort());
  });

  it('allows exactly those transitions and forbids every other combination', () => {
    expect(checkExhaustively(machine, expected)).toBeGreaterThan(0);
  });

  it('only uses its own states, events and guards', () => {
    for (const t of machine.transitions) {
      if (t.from !== null) expect(machine.states).toContain(t.from);
      if (t.to !== 'previous') expect(machine.states).toContain(t.to);
      expect(machine.events).toContain(t.event);
      if (t.guard) expect(machine.guards).toContain(t.guard);
    }
  });
});

describe('named amendments', () => {
  it('UD-19: a material re-read or an edited citation keeps Confirmed', () => {
    expect(nextState(SM1, 'confirmed', 'material_reread', 'system')).toBe('confirmed');
    expect(nextState(SM1, 'confirmed', 'cited_message_edited', 'system')).toBe('confirmed');
  });

  it('INV-02: only a member confirms a decision or a link; the system never does', () => {
    for (const sm of [SM1, SM2] as const) {
      for (const t of (sm as unknown as StateMachine<string, string, string>).transitions) {
        if (t.to === 'confirmed' && t.from !== 'confirmed') expect(t.actor, `${sm.id} ${t.event}`).toBe('member');
      }
    }
  });

  it('OV6-9: Set status on a materially newer version offers Confirmed, Unresolved and Not a decision from Not a decision', () => {
    const holding = new Set(['material_pending'] as const);
    expect(nextState(SM1, 'not_a_decision', 'verify_confirmed', 'member', holding)).toBe('confirmed');
    expect(nextState(SM1, 'not_a_decision', 'verify_unresolved', 'member', holding)).toBe('unresolved');
    expect(nextState(SM1, 'not_a_decision', 'mark_not_a_decision', 'member', holding)).toBe('not_a_decision');
    expect(nextState(SM1, 'not_a_decision', 'verify_confirmed', 'member')).toBeNull();
  });

  it('X2: a resurfaced rejection stays Rejected; no system event moves it back to Suggested', () => {
    for (const event of SM2.events) expect(nextState(SM2, 'rejected', event, 'system')).not.toBe('suggested');
    expect(nextState(SM2, 'rejected', 'ai_rejudged', 'system')).toBe('rejected');
  });

  it('UD-28: Unresolved, Not a decision and Superseded can be reaffirmed only while "Changed since analysis"', () => {
    for (const s of ['unresolved', 'not_a_decision', 'superseded'] as const) {
      expect(nextState(SM1, s, 'reaffirm', 'member', new Set(['changed_since_analysis'] as const))).toBe(s);
      expect(nextState(SM1, s, 'reaffirm', 'member')).toBeNull();
    }
  });

  it('UD-29: an explicit "unrelated" hides a Suggested link; other no-suggestion outcomes and decided links stay', () => {
    expect(nextState(SM2, 'suggested', 'judged_unrelated', 'system')).toBe('not_suggested');
    expect(nextState(SM2, 'suggested', 'judged_no_suggestion', 'system')).toBeNull();
    expect(nextState(SM2, 'not_suggested', 'scored', 'system')).toBe('suggested');
    expect(nextState(SM2, 'confirmed', 'judged_unrelated', 'system')).toBeNull();
    expect(nextState(SM2, 'rejected', 'judged_unrelated', 'system')).toBeNull();
  });

  it('K3: not_suggested is hidden and only the system creates or leaves it', () => {
    for (const t of SM2.transitions) if (t.from === 'not_suggested' || t.to === 'not_suggested') expect(t.actor).toBe('system');
  });
});

describe('cursorTarget (SM-6, INV-22)', () => {
  const ready: CursorInput = {
    runKind: 'catchup',
    windowKind: 'automatic',
    status: 'ready',
    fullCoverage: true,
    discarded: false,
    upperBound: '2026-11-29T10:00:00.000Z',
    continuationStartBound: null,
  };

  it('moves to the run’s own bound on an automatic, fully covered Ready run with no discards', () => {
    expect(cursorTarget(ready)).toBe(ready.upperBound);
  });

  it('after a resumed catch-up, moves to the bound of the run that began it (W1, UD-25)', () => {
    expect(cursorTarget({ ...ready, continuationStartBound: '2026-11-29T08:00:00.000Z' })).toBe('2026-11-29T08:00:00.000Z');
  });

  it.each([
    ['a custom range', { windowKind: 'custom' as const }],
    ['a Partial run', { status: 'partial' as const }],
    ['a Failed run', { status: 'failed' as const }],
    ['incomplete coverage', { fullCoverage: false }],
    ['a discarded result', { discarded: true }],
    ['a scan', { runKind: 'scan' as const }],
    ['an explain run', { runKind: 'explain' as const }],
  ])('never moves for %s', (_name, change) => {
    expect(cursorTarget({ ...ready, ...change })).toBeNull();
  });
});
