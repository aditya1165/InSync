// Classification at read time (design §6 OVC4; PC §4.5), PR-state labels incl. UD-27 (§14.86, unit half),
// the DR4-6 neutral tone, and INV-09: no citation never means "no impact"; Non-breaking only from the
// additive-only rule.
import { describe, expect, it } from 'vitest';
import type { Citation } from '#shared/dto/cards.ts';
import type { PrState } from '#shared/enums.ts';
import { formatLabel } from '#shared/vocabulary.ts';
import { assessImpact, classificationChip, classify, type StoredImpactFacts } from '../../../server/rules/classification.ts';
import type { FieldChange, OperationDiff } from '../../../server/rules/contractDiff.ts';
import { classificationTone, prStateLabel, prStateLabelRef } from '../../../server/rules/prLabels.ts';
import { GET_USER } from './helpers/scenario.ts';

const facts = (kinds: StoredImpactFacts['changedElements'][number]['kind'][], citationCount: number, uncertainReasons: StoredImpactFacts['uncertainReasons'] = []): StoredImpactFacts => ({
  changedElements: kinds.map((kind) => ({ kind })),
  citationCount,
  uncertainReasons,
});

describe('PR-state labels (design §6, UD-27, X8)', () => {
  it.each([
    ['open', 'main', 'may_affect_open', 'May affect · PR open/draft'],
    ['draft', 'main', 'may_affect_open', 'May affect · PR open/draft'],
    ['merged', 'main', 'affects_main_merged', 'Affects main · merged'],
    ['merged', 'release/1.x', 'merged_not_main', 'Merged into release/1.x · not main'],
    ['closed', 'main', 'closed_not_merged', 'Closed · not merged'],
    ['closed', 'release/1.x', 'closed_not_merged', 'Closed · not merged'],
    ['open', 'release/1.x', 'may_affect_open', 'May affect · PR open/draft'],
  ] as const)('%s into %s → %s', (prState, baseRef, expected, text) => {
    const input = { prState: prState as PrState, baseRef, defaultBranch: 'main' };
    expect(prStateLabel(input)).toBe(expected);
    expect(formatLabel(prStateLabelRef(input))).toBe(text);
  });

  it('DR4-6: only "Closed · not merged" and "Merged into <branch> · not main" are neutral', () => {
    expect(classificationTone('closed_not_merged')).toBe('neutral');
    expect(classificationTone('merged_not_main')).toBe('neutral');
    expect(classificationTone('may_affect_open')).toBe('normal');
    expect(classificationTone('affects_main_merged')).toBe('normal');
  });
});

describe('classification table (PC §4.5 as amended)', () => {
  it.each([
    ['removed + cited + merged into main', ['removed_field'], 1, 'affects_main_merged', 'breaking', 'cited'],
    ['renamed + cited + open (S-1)', ['renamed_field'], 1, 'may_affect_open', 'potentially_breaking', 'cited'],
    ['path changed + cited + open', ['path_changed'], 1, 'may_affect_open', 'potentially_breaking', 'cited'],
    ['cited + closed without merging (§14.86)', ['removed_field'], 1, 'closed_not_merged', 'potentially_breaking', 'cited'],
    ['cited + merged into a release branch (§14.86)', ['removed_field'], 1, 'merged_not_main', 'potentially_breaking', 'cited'],
    ['removed + uncited + open', ['removed_field'], 0, 'may_affect_open', 'potentially_breaking', 'impact_uncertain'],
    ['removed + uncited + merged into main: never Breaking without a citation', ['removed_field'], 0, 'affects_main_merged', 'potentially_breaking', 'impact_uncertain'],
    ['method changed + uncited', ['method_changed'], 0, 'may_affect_open', 'potentially_breaking', 'impact_uncertain'],
    ['added only (S-2)', ['added_field'], 0, 'may_affect_open', 'non_breaking', null],
    ['added only + merged into main', ['added_field'], 0, 'affects_main_merged', 'non_breaking', null],
  ] as const)('%s', (_name, kinds, citations, label, classification, certainty) => {
    expect(classify(facts([...kinds], citations), label)).toEqual({ classification, certainty });
  });

  it('no verifiable change is Unknown with "Impact uncertain", never Non-breaking (INV-09)', () => {
    expect(classify(facts([], 0, ['no_verifiable_change']), 'may_affect_open')).toEqual({ classification: 'unknown', certainty: 'impact_uncertain' });
    expect(classify(facts([], 0), 'affects_main_merged')).toEqual({ classification: 'unknown', certainty: 'impact_uncertain' });
  });

  it.each(['patch_missing', 'patch_truncated', 'patch_not_applicable', 'patch_diff_disagree', 'external_ref', 'contract_unparsable'] as const)(
    'an uncertain contract (%s) is Unknown with "Impact uncertain"',
    (reason) => {
      expect(classify(facts([], 0, [reason]), 'affects_main_merged')).toEqual({ classification: 'unknown', certainty: 'impact_uncertain' });
    },
  );

  it('added fields plus an unclassified change are not "additive only"', () => {
    expect(classify(facts(['added_field'], 0, ['no_verifiable_change']), 'may_affect_open')).toEqual({ classification: 'unknown', certainty: 'impact_uncertain' });
  });

  it('a merge alone changes only the label and the classification, never the stored facts (W5)', () => {
    const stored = facts(['renamed_field'], 1);
    expect(classify(stored, 'may_affect_open').classification).toBe('potentially_breaking');
    expect(classify(stored, 'affects_main_merged').classification).toBe('breaking');
  });
});

describe('classification chip (DR4-6)', () => {
  it.each([
    [{ classification: 'potentially_breaking', certainty: 'cited' }, 'closed_not_merged', 'Potentially breaking', 'neutral'],
    [{ classification: 'potentially_breaking', certainty: 'impact_uncertain' }, 'merged_not_main', 'Impact uncertain', 'neutral'],
    [{ classification: 'potentially_breaking', certainty: 'cited' }, 'may_affect_open', 'Potentially breaking', 'normal'],
    [{ classification: 'breaking', certainty: 'cited' }, 'affects_main_merged', 'Breaking', 'normal'],
    [{ classification: 'non_breaking', certainty: null }, 'may_affect_open', 'Non-breaking', 'normal'],
    [{ classification: 'unknown', certainty: 'impact_uncertain' }, 'closed_not_merged', 'Unknown', 'neutral'],
  ] as const)('%j beside %s', (classified, label, text, tone) => {
    const chip = classificationChip(classified, label);
    expect(formatLabel(chip.label)).toBe(text);
    expect(chip.tone).toBe(tone);
  });
});

describe('assessImpact: the facts stored at analysis time', () => {
  const citation = { field: 'user_name' } as Citation;
  const op = (changes: FieldChange[], otherChanges: string[] = []): OperationDiff => ({ operation: GET_USER, status: 'diffed', changes, otherChanges });
  const removed = { kind: 'removed_field', old: 'user_name', new: null, possibleRename: false } as const;
  const added = { kind: 'added_field', old: null, new: 'email_verified', possibleRename: false } as const;
  const read = { field: 'user_name', receiver: 'session', path: 'a.ts', line: 3, ref: { kind: 'file_lines', path: 'a.ts', sha: 'c'.repeat(40), start: 3, end: 3 } } as const;

  it('a cited breaking change has no uncertain reason', () => {
    expect(assessImpact({ operations: [op([removed])], citations: [citation], uncertainReads: [] })).toEqual({ changedElements: [removed], uncertainReasons: [] });
  });

  it('an uncited breaking change says "no reference found", plus "uncited read" when a read sits on another receiver', () => {
    expect(assessImpact({ operations: [op([removed])], citations: [], uncertainReads: [] }).uncertainReasons).toEqual(['no_reference_found']);
    expect(assessImpact({ operations: [op([removed])], citations: [], uncertainReads: [read] }).uncertainReasons).toEqual(['uncited_read', 'no_reference_found']);
  });

  it('additive only has no uncertain reason; an unclassified change is "no verifiable change"', () => {
    expect(assessImpact({ operations: [op([added])], citations: [], uncertainReads: [] }).uncertainReasons).toEqual([]);
    expect(assessImpact({ operations: [op([], ['type changed: avatar_url'])], citations: [], uncertainReads: [] }).uncertainReasons).toEqual(['no_verifiable_change']);
    expect(assessImpact({ operations: [op([added], ['type changed: avatar_url'])], citations: [], uncertainReads: [] }).uncertainReasons).toEqual(['no_verifiable_change']);
    expect(assessImpact({ operations: [op([])], citations: [], uncertainReads: [] }).uncertainReasons).toEqual(['no_verifiable_change']);
    expect(assessImpact({ operations: [{ operation: GET_USER, status: 'untouched' }], citations: [], uncertainReads: [] }).uncertainReasons).toEqual(['no_verifiable_change']);
  });

  it('an uncertain contract carries its reason', () => {
    expect(assessImpact({ operations: [{ operation: GET_USER, status: 'uncertain', reason: 'patch_missing' }], citations: [], uncertainReads: [] })).toEqual({
      changedElements: [],
      uncertainReasons: ['patch_missing'],
    });
  });

  it('round trip: stored facts classify as the table says', () => {
    const stored = assessImpact({ operations: [op([removed])], citations: [], uncertainReads: [] });
    expect(classify({ changedElements: stored.changedElements, citationCount: 0, uncertainReasons: stored.uncertainReasons }, 'affects_main_merged')).toEqual({
      classification: 'potentially_breaking',
      certainty: 'impact_uncertain',
    });
  });
});
