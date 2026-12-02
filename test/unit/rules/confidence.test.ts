// §14.40, unit half (design §6 R2-15, V12, UD-18; PC §4.5; NFR-TR-04, FR-DL-06/08, HA-18, UD-29): the
// confidence table, E with S = unrelated → High with the flag, C never changes the score; the link
// headline incl. K-5.
import { describe, expect, it } from 'vitest';
import type { JudgeAgreement } from '#shared/enums.ts';
import {
  cardLinkSignals,
  endpointOverlapSignal,
  explicitReferenceSignal,
  linkConfidence,
  timingSignal,
  type PairSignals,
} from '../../../server/rules/confidence.ts';
import { linkHeadline } from '../../../server/rules/headline.ts';

const s = (over: Partial<PairSignals>): PairSignals => ({ explicitReference: false, endpointOverlap: false, timing: false, agreement: null, ...over });
const E = { explicitReference: true };
const O = { endpointOverlap: true };
const T = { timing: true };
const S = { agreement: 'implements' as JudgeAgreement };
const unrelated = { agreement: 'unrelated' as JudgeAgreement };

describe('§14.40: the confidence table', () => {
  it.each([
    ['E', s(E), 'high', false],
    ['E with S = unrelated (V12)', s({ ...E, ...unrelated }), 'high', true],
    ['E + O (S-1, UD-18)', s({ ...E, ...O }), 'high', false],
    ['E + O + T + S', s({ ...E, ...O, ...T, ...S }), 'high', false],
    ['O + S + T', s({ ...O, ...S, ...T }), 'high', false],
    ['O + S', s({ ...O, ...S }), 'medium', false],
    ['S + T', s({ ...S, ...T }), 'medium', false],
    ['O alone', s(O), 'low', false],
    ['S alone', s(S), 'low', false],
    ['O + T (T adds nothing without S)', s({ ...O, ...T }), 'low', false],
    ['O with S = related', s({ ...O, agreement: 'related' }), 'low', false],
    ['O with S = unclear', s({ ...O, agreement: 'unclear' }), 'low', false],
  ] as const)('%s → %s', (_name, signals, confidence, disagree) => {
    const score = linkConfidence(signals);
    expect(score.confidence).toBe(confidence);
    expect(score.signalsDisagree).toBe(disagree);
    expect(score.outcome).toBe('scored');
  });

  it.each([
    ['T alone', s(T), 'judged_no_suggestion'],
    ['no signals', s({}), 'judged_no_suggestion'],
    ['unclear + T', s({ ...T, agreement: 'unclear' }), 'judged_no_suggestion'],
    ['S = unrelated without E', s(unrelated), 'judged_unrelated'],
    ['O + T with S = unrelated (UD-29)', s({ ...O, ...T, ...unrelated }), 'judged_unrelated'],
  ] as const)('%s → no suggestion (%s)', (_name, signals, outcome) => {
    expect(linkConfidence(signals)).toMatchObject({ confidence: null, outcome, signalsDisagree: false });
  });

  it('lists the pair-wide signals behind the score (S only for implements)', () => {
    expect(linkConfidence(s({ ...E, ...O, ...T, ...S })).signals).toEqual(['explicit_reference', 'endpoint_overlap', 'timing', 'semantic_agreement']);
    expect(linkConfidence(s({ ...E, ...unrelated })).signals).toEqual(['explicit_reference']);
  });

  it('C is shown per task and never changes the shared score (R2-15, UD-18)', () => {
    const pair = linkConfidence(s({ ...E, ...O }));
    expect(cardLinkSignals(pair.signals, true)).toEqual(['explicit_reference', 'endpoint_overlap', 'cited_field_use']);
    expect(cardLinkSignals(pair.signals, false)).toEqual(['explicit_reference', 'endpoint_overlap']);
    // The score takes no task input at all: two tasks, one with a citation, get the same score.
    expect(linkConfidence(s({ ...E, ...O }))).toEqual(pair);
  });
});

describe('pair-wide signals', () => {
  const thread = { decisionId: 'DEC-12', channelId: 'C0000001', rootTs: '1700000000.000100', messageTs: ['1700000000.000100', '1700000100.000200'] };
  const pr = (title: string, body: string, referencedThreads: Array<{ channelId: string; rootTs: string }> = []) => ({ title, body, referencedThreads });

  it.each([
    ['DEC-n in the body', pr('x', 'Implements DEC-12.'), true],
    ['DEC-n in the title', pr('DEC-12: rename', ''), true],
    ['a longer DEC number', pr('x', 'See DEC-123'), false],
    ['a permalink to the root', pr('x', '', [{ channelId: 'C0000001', rootTs: '1700000000.000100' }]), true],
    ['a permalink to a reply', pr('x', '', [{ channelId: 'C0000001', rootTs: '1700000100.000200' }]), true],
    ['the same ts in another channel', pr('x', '', [{ channelId: 'C0000002', rootTs: '1700000000.000100' }]), false],
    ['the root timestamp in the body', pr('x', 'thread 1700000000.000100'), true],
    ['nothing', pr('Refactor', 'Cleanup.'), false],
  ])('E: %s', (_name, p, expected) => {
    expect(explicitReferenceSignal({ ...thread, pr: p })).toBe(expected);
  });

  it('with no decision ID yet, a DEC number can’t match', () => {
    expect(explicitReferenceSignal({ ...thread, decisionId: null, pr: pr('x', 'DEC-12') })).toBe(false);
  });

  it.each([
    ['a changed field', ['user_name'], true],
    ['the changed endpoint', ['GET /users/{id}'], true],
    ['the changed endpoint as another template', ['/users/:id'], true],
    ['nothing in common', ['created_at', '/orders'], false],
  ])('O: %s', (_name, mentioned, expected) => {
    expect(endpointOverlapSignal({ mentionedIdentifiers: mentioned, changedOperations: [{ method: 'GET', pathTemplate: '/users/{id}' }], changedIdentifiers: ['user_name', 'display_name'] })).toBe(expected);
  });

  it.each([
    ['overlapping activity', '2026-11-10T00:00:00Z', '2026-11-12T00:00:00Z', '2026-11-11T00:00:00Z', '2026-11-11T01:00:00Z', true],
    ['PR 7 days after the thread', '2026-11-18T00:00:00Z', '2026-11-19T00:00:00Z', '2026-11-10T00:00:00Z', '2026-11-11T00:00:00Z', true],
    ['PR 7 days before the thread (either order, HA-18)', '2026-11-01T00:00:00Z', '2026-11-03T00:00:00Z', '2026-11-10T00:00:00Z', '2026-11-11T00:00:00Z', true],
    ['8 days apart', '2026-11-19T00:00:01Z', '2026-11-20T00:00:00Z', '2026-11-10T00:00:00Z', '2026-11-11T00:00:00Z', false],
  ])('T: %s', (_name, createdAt, updatedAt, firstAt, lastAt, expected) => {
    expect(timingSignal({ pr: { createdAt, updatedAt }, thread: { firstAt, lastAt }, windowDays: 7 })).toBe(expected);
  });

  it('T reads its window from the argument (rules.json link.timingWindowDays)', () => {
    const input = { pr: { createdAt: '2026-11-19T00:00:01Z', updatedAt: '2026-11-20T00:00:00Z' }, thread: { firstAt: '2026-11-10T00:00:00Z', lastAt: '2026-11-11T00:00:00Z' } };
    expect(timingSignal({ ...input, windowDays: 7 })).toBe(false);
    expect(timingSignal({ ...input, windowDays: 9 })).toBe(true);
  });
});

describe('link headline (FR-DL-08, K-5)', () => {
  const possible = { key: 'uncertainty.possible_match', params: {} };
  const notConfirmed = { key: 'uncertainty.not_confirmed_connection', params: {} };

  it.each([
    ['no human status (S-2), any confidence', null, false, 'high', [possible, notConfirmed]],
    ['Unresolved', 'unresolved', false, 'high', [possible, notConfirmed]],
    ['Not a decision', 'not_a_decision', false, 'medium', [possible, notConfirmed]],
    ['Confirmed, High', 'confirmed', false, 'high', []],
    ['Confirmed, Medium', 'confirmed', false, 'medium', []],
    ['Confirmed, Low', 'confirmed', false, 'low', [possible]],
    ['Confirmed, user-created link', 'confirmed', false, null, []],
    ['Confirmed on an older version with a materially newer current one (K-5)', 'confirmed', true, 'high', [{ key: 'link.headline_decision_changed', params: {} }]],
    ['Unresolved with a materially newer current one', 'unresolved', true, 'high', [possible, notConfirmed]],
  ] as const)('%s', (_name, humanStatus, currentIsMateriallyNewer, confidence, expected) => {
    expect(linkHeadline({ humanStatus, currentIsMateriallyNewer, confidence })).toEqual(expected);
  });
});
