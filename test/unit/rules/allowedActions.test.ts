// allowedActions (C10; design §9 item 9; V1-C, X9, OV6-9, X2, DR3-8, DR4-3).
import { describe, expect, it } from 'vitest';
import type { ActionState } from '#shared/dto/common.ts';
import { RESOLVING_ACTIONS, type Availability } from '#shared/enums.ts';
import { allowedActions, type AllowedActionsInput } from '../../../server/rules/sm/allowedActions.ts';

const byAction = (actions: ActionState[]) => new Map(actions.map((a) => [a.action, a]));
const names = (actions: ActionState[]) => actions.map((a) => a.action).sort();

const impact = (state: 'needs_review' | 'snoozed' | 'resolved', availability: Availability, undo: 'open' | 'resolved' | null = null): AllowedActionsInput => ({
  itemType: 'impact',
  state,
  availability,
  flags: { undo: undo ? { restores: undo } : null, analysisRetryable: false },
});

describe('allowedActions: impacts (SM-4, FR-RV-04)', () => {
  it('Needs review offers Confirm, Not relevant, Remind later and Dismiss, all enabled, nothing else', () => {
    const actions = allowedActions(impact('needs_review', 'available'));
    expect(names(actions)).toEqual(['confirm', 'dismiss', 'not_relevant', 'remind_later']);
    expect(actions.every((a) => a.enabled && a.reason === null)).toBe(true);
    expect(byAction(actions).get('remind_later')?.options).toEqual(['in_1_hour', 'tomorrow_0900']);
  });

  it('Resolved offers Reopen; Snoozed offers nothing but Undo', () => {
    expect(names(allowedActions(impact('resolved', 'available')))).toEqual(['reopen']);
    expect(names(allowedActions(impact('snoozed', 'available', 'open')))).toEqual(['undo']);
  });

  it('offers Retry for a failed or invalid explanation', () => {
    const actions = allowedActions({ ...impact('needs_review', 'available'), flags: { undo: null, analysisRetryable: true } } as AllowedActionsInput);
    expect(byAction(actions).get('retry_analysis')?.enabled).toBe(true);
  });
});

describe.each(['unavailable', 'expired'] as const)('allowedActions with %s evidence (V1-C, OV4-14)', (availability) => {
  const reason = availability === 'unavailable' ? 'evidence_unavailable' : 'checking_evidence';

  it('disables every resolving action, focusable with its reason (DR3-8, DR4-3)', () => {
    const inputs: AllowedActionsInput[] = [
      impact('needs_review', availability),
      { itemType: 'link', state: 'suggested', availability, flags: { decisionChanged: false, prChangedSinceRejected: false, undo: null } },
      { itemType: 'decision', state: 'candidate', availability, flags: { materialPending: false, changedSinceAnalysis: false, undo: null } },
    ];
    for (const input of inputs) {
      for (const a of allowedActions(input)) {
        if ((RESOLVING_ACTIONS as readonly string[]).includes(a.action)) {
          expect(a, `${input.itemType} ${a.action}`).toMatchObject({ enabled: false, reason });
        }
      }
    }
  });

  it('keeps Retry evidence enabled on every item type', () => {
    for (const itemType of ['impact', 'link', 'decision'] as const) {
      const input =
        itemType === 'impact'
          ? impact('needs_review', availability)
          : itemType === 'link'
            ? ({ itemType, state: 'suggested', availability, flags: { decisionChanged: false, prChangedSinceRejected: false, undo: null } } as const)
            : ({ itemType, state: 'candidate', availability, flags: { materialPending: false, changedSinceAnalysis: false, undo: null } } as const);
      expect(byAction(allowedActions(input)).get('retry_evidence')).toMatchObject({ enabled: true, reason: null });
    }
  });

  it('keeps Remind later for impacts', () => {
    expect(byAction(allowedActions(impact('needs_review', availability))).get('remind_later')).toMatchObject({ enabled: true });
  });

  it('keeps Reopen, and Undo back to Needs review or Suggested; Undo to a resolved state waits for evidence', () => {
    expect(byAction(allowedActions(impact('resolved', availability))).get('reopen')).toMatchObject({ enabled: true });
    expect(byAction(allowedActions(impact('resolved', availability, 'open'))).get('undo')).toMatchObject({ enabled: true });
    expect(byAction(allowedActions(impact('needs_review', availability, 'resolved'))).get('undo')).toMatchObject({ enabled: false, reason });
    const link = allowedActions({ itemType: 'link', state: 'confirmed', availability, flags: { decisionChanged: false, prChangedSinceRejected: false, undo: { restores: 'open' } } });
    expect(byAction(link).get('undo')).toMatchObject({ enabled: true });
  });
});

describe('allowedActions: available evidence', () => {
  it('offers no Retry evidence while evidence is available', () => {
    expect(byAction(allowedActions(impact('needs_review', 'available'))).has('retry_evidence')).toBe(false);
  });

  it('X9: evidence Slack reports deleted reaches allowedActions as available, so the item stays resolvable', () => {
    // rules/availability (WP2) ignores deleted subjects; allowedActions then sees `available`.
    const decision = allowedActions({ itemType: 'decision', state: 'candidate', availability: 'available', flags: { materialPending: false, changedSinceAnalysis: false, undo: null } });
    expect(byAction(decision).get('set_status')).toMatchObject({ enabled: true, reason: null });
  });
});

describe('allowedActions: links (SM-2, V5, X2, DR4-1)', () => {
  const link = (state: 'suggested' | 'confirmed' | 'rejected' | 'stale', decisionChanged = false, prChangedSinceRejected = false) =>
    allowedActions({ itemType: 'link', state, availability: 'available', flags: { decisionChanged, prChangedSinceRejected, undo: null } });

  it('Suggested offers Confirm link and Reject', () => {
    expect(names(link('suggested'))).toEqual(['confirm_link', 'reject_link']);
  });

  it('a decided link offers no review until it is flagged', () => {
    expect(names(link('confirmed'))).toEqual([]);
    expect(names(link('rejected'))).toEqual([]);
    expect(names(link('stale'))).toEqual([]);
  });

  it('a link decided on an older version offers Confirm link and Reject again (V5)', () => {
    expect(names(link('confirmed', true))).toEqual(['confirm_link', 'reject_link']);
    expect(names(link('rejected', true))).toEqual(['confirm_link', 'reject_link']);
  });

  it('offers Undo only where SM-2 has an undo row: never on a stale or suggested link', () => {
    const withUndo = (state: 'suggested' | 'confirmed' | 'rejected' | 'stale') =>
      names(allowedActions({ itemType: 'link', state, availability: 'available', flags: { decisionChanged: false, prChangedSinceRejected: false, undo: { restores: 'open' } } }));
    expect(withUndo('stale')).toEqual([]);
    expect(withUndo('suggested')).toEqual(['confirm_link', 'reject_link']);
    expect(withUndo('confirmed')).toEqual(['undo']);
    expect(withUndo('rejected')).toEqual(['undo']);
  });

  it('a rejection whose PR was reworked offers Confirm link and Reject, still rejected (X2)', () => {
    expect(names(link('rejected', false, true))).toEqual(['confirm_link', 'reject_link']);
  });
});

describe('allowedActions: decisions (SM-1, OV6-9, V3)', () => {
  const options = (state: 'candidate' | 'confirmed' | 'unresolved' | 'not_a_decision' | 'superseded', materialPending = false, changedSinceAnalysis = false) =>
    byAction(allowedActions({ itemType: 'decision', state, availability: 'available', flags: { materialPending, changedSinceAnalysis, undo: null } })).get('set_status')?.options ?? null;

  it('follows SM-1 for each status', () => {
    expect(options('candidate')).toEqual(['confirmed', 'unresolved', 'not_a_decision']);
    expect(options('unresolved')).toEqual(['confirmed']);
    expect(options('confirmed')).toEqual(['superseded']);
    expect(options('not_a_decision')).toBeNull();
    expect(options('superseded')).toBeNull();
  });

  it('offers Undo on a decision only from a human status (SM-1 has no undo row from Candidate)', () => {
    const undoOf = (state: 'candidate' | 'confirmed') =>
      allowedActions({ itemType: 'decision', state, availability: 'available', flags: { materialPending: false, changedSinceAnalysis: false, undo: { restores: 'open' } } }).some((a) => a.action === 'undo');
    expect(undoOf('candidate')).toBe(false);
    expect(undoOf('confirmed')).toBe(true);
  });

  it('offers re-confirm (V3) or reaffirm (UD-28) of the current status while "Changed since analysis"', () => {
    expect(options('confirmed', false, true)).toEqual(['confirmed', 'superseded']);
    expect(options('unresolved', false, true)).toEqual(['confirmed', 'unresolved']);
    expect(options('not_a_decision', false, true)).toEqual(['not_a_decision']);
    expect(options('superseded', false, true)).toEqual(['superseded']);
  });

  it('keeps the OV6-9 Candidate options for a materially newer reading, with or without the edit flag (UD-28)', () => {
    expect(options('superseded', true, true)).toEqual(['confirmed', 'unresolved', 'not_a_decision']);
  });

  it('treats a materially newer pending version as a Candidate, whatever the earlier status (OV6-9)', () => {
    for (const state of ['confirmed', 'unresolved', 'not_a_decision', 'superseded'] as const) {
      expect(options(state, true), state).toEqual(['confirmed', 'unresolved', 'not_a_decision']);
    }
  });
});

describe('allowedActions: mappings (SM-5)', () => {
  const mapping = (state: 'not_verified' | 'verified' | 'outdated' | 'removed', availability: Availability = 'available') =>
    allowedActions({ itemType: 'mapping', state, availability, flags: { undo: state === 'removed' ? { restores: 'open' } : null } });

  it('follows SM-5', () => {
    expect(names(mapping('not_verified'))).toEqual(['edit_mapping', 'remove_mapping', 'verify_mapping']);
    expect(names(mapping('verified'))).toEqual(['edit_mapping', 'remove_mapping', 'unverify_mapping']);
    expect(names(mapping('outdated'))).toEqual(['edit_mapping', 'remove_mapping']);
    expect(names(mapping('removed'))).toEqual(['undo']);
  });

  it('a head that could not be inspected keeps every mapping action and adds Retry evidence (V-25)', () => {
    expect(names(mapping('verified', 'unavailable'))).toEqual(['edit_mapping', 'remove_mapping', 'retry_evidence', 'unverify_mapping']);
    expect(allowedActions({ itemType: 'mapping', state: 'verified', availability: 'unavailable', flags: { undo: null } }).every((a) => a.enabled)).toBe(true);
  });
});
