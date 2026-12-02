// Mapping verification (K-2, V1-B), materiality (R2-1, V3) and the derived decision and link flags
// (K-6, OV4-16, W4, OV5-4, UD-28; V5, X2, OV6-5, V12, DR4-1).
import { describe, expect, it } from 'vitest';
import type { HumanStatus } from '#shared/enums.ts';
import { decisionFlags, type DecisionFlagInput } from '../../../server/rules/decisionFlags.ts';
import { linkFlags, type LinkFlagInput } from '../../../server/rules/linkFlags.ts';
import { isMappingVerified, mappingState, type MappingRow } from '../../../server/rules/mappingStatus.ts';
import { isMaterialChange, type ReadingFacts } from '../../../server/rules/materiality.ts';

describe('mapping verification (design §6, R2-16, V1-B, K-2)', () => {
  const verified: MappingRow = { mappingStatus: 'verified', mappingVersion: 3, verifiedVersion: 3, outdatedReason: null, removedAt: null };

  it.each([
    ['verified on the current mapping version', verified, 'verified', true],
    ['verified on an older mapping version (a material edit since)', { ...verified, verifiedVersion: 2 }, 'not_verified', false],
    ['outdated although verified_version = mapping_version (K-2)', { ...verified, outdatedReason: 'path missing at head' }, 'outdated', false],
    ['never verified', { ...verified, mappingStatus: 'not_verified', verifiedVersion: null }, 'not_verified', false],
    ['outdated and not verified', { ...verified, mappingStatus: 'not_verified', verifiedVersion: null, outdatedReason: 'path missing at head' }, 'outdated', false],
    ['removed', { ...verified, removedAt: '2026-11-29T00:00:00Z' }, 'removed', false],
  ] as const)('%s', (_name, row, state, isVerified) => {
    expect(mappingState(row)).toBe(state);
    expect(isMappingVerified(row)).toBe(isVerified);
  });
});

describe('materiality (design §4 decision_version, R2-1)', () => {
  const reading: ReadingFacts = {
    summary: 'Rename user_name to display_name in the profile response.',
    aiStatus: 'likely_agreed',
    evidence: [
      { ts: '1700000000.000100', role: 'proposal', digest: 'a'.repeat(64) },
      { ts: '1700000100.000200', role: 'agreement', digest: 'b'.repeat(64) },
    ],
  };

  it.each([
    ['the same reading', reading, false],
    ['whitespace-only summary differences', { ...reading, summary: '  Rename user_name to display_name   in the profile response. ' }, false],
    ['evidence in another order', { ...reading, evidence: [...reading.evidence].reverse() }, false],
    ['an edit that changes only digests ("Changed since analysis" instead)', { ...reading, evidence: reading.evidence.map((e) => ({ ...e, digest: 'c'.repeat(64) })) }, false],
    ['a different proposition', { ...reading, summary: 'Keep user_name and add display_name.' }, true],
    ['a different status', { ...reading, aiStatus: 'unresolved' }, true],
    ['an added evidence message', { ...reading, evidence: [...reading.evidence, { ts: '1700000200.000300', role: 'agreement', digest: 'd'.repeat(64) }] }, true],
    ['a removed evidence message', { ...reading, evidence: reading.evidence.slice(0, 1) }, true],
    ['a changed evidence role', { ...reading, evidence: [reading.evidence[0]!, { ...reading.evidence[1]!, role: 'change' }] }, true],
  ] as const)('%s → material = %s', (_name, next, material) => {
    expect(isMaterialChange(reading, next)).toBe(material);
  });
});

describe('decision flags (K-6, OV4-16, W4, OV5-4, UD-28)', () => {
  const digests = { '1700000000.000100': 'a'.repeat(64), '1700000100.000200': 'b'.repeat(64) };
  const input = (over: Partial<DecisionFlagInput>): DecisionFlagInput => ({ humanStatus: 'confirmed', currentIsMateriallyNewer: false, boundDigests: digests, observedDigests: digests, ...over });
  const edited = { ...digests, '1700000100.000200': 'e'.repeat(64) };

  it('nothing changed → no flag', () => {
    expect(decisionFlags(input({}))).toEqual([]);
  });

  it('Confirmed with a materially newer version → "Changed since confirmed"', () => {
    expect(decisionFlags(input({ currentIsMateriallyNewer: true }))).toEqual(['changed_since_confirmed']);
  });

  it.each(['unresolved', 'not_a_decision', 'superseded'] as const)('%s with a materially newer version → "Changed since reviewed" (W4)', (status) => {
    expect(decisionFlags(input({ humanStatus: status, currentIsMateriallyNewer: true }))).toEqual(['changed_since_reviewed']);
  });

  it.each(['confirmed', 'unresolved', 'not_a_decision', 'superseded', null] as const)('an edited cited message → "Changed since analysis" (%s; UD-28)', (status) => {
    expect(decisionFlags(input({ humanStatus: status as HumanStatus | null, observedDigests: edited }))).toEqual(['changed_since_analysis']);
  });

  it('an edit followed by a material re-read shows only "Changed since confirmed" (OV4-16)', () => {
    expect(decisionFlags(input({ currentIsMateriallyNewer: true, observedDigests: edited }))).toEqual(['changed_since_confirmed']);
  });

  it('a cited reply missing from a successful read → "Changed since analysis" (OV6-7, X9)', () => {
    expect(decisionFlags(input({ observedDigests: { '1700000000.000100': 'a'.repeat(64) } }))).toEqual(['changed_since_analysis']);
  });

  it('an unrelated new reply leaves the flag off (OV5-4)', () => {
    expect(decisionFlags(input({ observedDigests: { ...digests, '1700000300.000400': 'f'.repeat(64) } }))).toEqual([]);
  });

  it('a thread never observed → no flag (availability covers it)', () => {
    expect(decisionFlags(input({ observedDigests: null }))).toEqual([]);
  });

  it('a reaffirmed status binds the digests shown, so the flag clears (V3, UD-28)', () => {
    expect(decisionFlags(input({ humanStatus: 'unresolved', boundDigests: edited, observedDigests: edited }))).toEqual([]);
  });

  it('no human status and a materially newer flag input → only the digest comparison applies', () => {
    expect(decisionFlags(input({ humanStatus: null, currentIsMateriallyNewer: true }))).toEqual([]);
  });
});

describe('link flags (V5, X2, OV6-5, V12; DR4-1 order)', () => {
  const base: LinkFlagInput = {
    state: 'rejected',
    decisionChangedSinceDecided: false,
    rejectedAtHeadSha: '1'.repeat(40),
    currentHeadSha: '1'.repeat(40),
    aiJudgment: null,
    explicitReferenceWithUnrelated: false,
  };
  const reworked = { currentHeadSha: '2'.repeat(40), aiJudgment: { onCurrentDecisionVersion: true, judgedHeadSha: '2'.repeat(40), scoresSuggestion: true } };

  it('a suggested link has no flags, even when the decision changed', () => {
    expect(linkFlags({ ...base, state: 'suggested', rejectedAtHeadSha: null, decisionChangedSinceDecided: true })).toEqual([]);
  });

  it.each(['confirmed', 'rejected'] as const)('a %s link decided on an older version → "Decision changed" (V5)', (state) => {
    expect(linkFlags({ ...base, state, decisionChangedSinceDecided: true })).toEqual(['decision_changed']);
  });

  it('a stale link carries no decision-changed flag (SM-2 has no review from Stale)', () => {
    expect(linkFlags({ ...base, state: 'stale', decisionChangedSinceDecided: true })).toEqual([]);
  });

  it('a rejected link whose PR changed and that the AI now matches → "PR changed since rejected" (X2)', () => {
    expect(linkFlags({ ...base, ...reworked })).toEqual(['pr_changed_since_rejected']);
  });

  it('both warnings stack in DR4-1’s order', () => {
    expect(linkFlags({ ...base, ...reworked, decisionChangedSinceDecided: true })).toEqual(['decision_changed', 'pr_changed_since_rejected']);
  });

  it.each([
    ['the head is unchanged', { aiJudgment: reworked.aiJudgment, currentHeadSha: '1'.repeat(40) }],
    ['the AI judged an older head (an evidence-only refresh, OV6-5)', { ...reworked, aiJudgment: { ...reworked.aiJudgment, judgedHeadSha: '1'.repeat(40) } }],
    ['the AI judged an older decision version', { ...reworked, aiJudgment: { ...reworked.aiJudgment, onCurrentDecisionVersion: false } }],
    ['the AI found no suggestion', { ...reworked, aiJudgment: { ...reworked.aiJudgment, scoresSuggestion: false } }],
    ['the AI never judged it', { ...reworked, aiJudgment: null }],
  ])('no resurfacing when %s', (_name, over) => {
    expect(linkFlags({ ...base, ...over })).toEqual([]);
  });

  it('a confirmed link never shows "PR changed since rejected"', () => {
    expect(linkFlags({ ...base, ...reworked, state: 'confirmed' })).toEqual([]);
  });

  it('E with S = unrelated adds "signals disagree" last, in any state (V12)', () => {
    expect(linkFlags({ ...base, state: 'suggested', rejectedAtHeadSha: null, explicitReferenceWithUnrelated: true })).toEqual(['signals_disagree']);
    expect(linkFlags({ ...base, ...reworked, decisionChangedSinceDecided: true, explicitReferenceWithUnrelated: true })).toEqual([
      'decision_changed',
      'pr_changed_since_rejected',
      'signals_disagree',
    ]);
  });
});
