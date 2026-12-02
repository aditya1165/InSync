// Impact facts at analysis time and classification at read time (design §6 OVC4, UD-27, DR4-6;
// PC §4.5; INV-09, FR-IE-02/03/06). Pure. The LLM never sets the classification.
//
// Read-time table: Breaking = a breaking-kind change, cited, and merged into the default branch;
// Potentially breaking = cited and open/draft, closed or merged elsewhere, or uncited ("Impact
// uncertain"); Non-breaking = additive only (a positive rule); Unknown = no verifiable change.
import type { Certainty, ChangeKind, Classification, ImpactUncertainReason, PrStateLabel } from '#shared/enums.ts';
import type { Citation } from '#shared/dto/cards.ts';
import { label, type LabelRef } from '#shared/vocabulary.ts';
import type { UncertainReadFact } from './citations.ts';
import { CONTRACT_UNCERTAIN_REASONS, type FieldChange, type OperationDiff } from './contractDiff.ts';
import { classificationTone } from './prLabels.ts';

const BREAKING_KINDS: ReadonlySet<ChangeKind> = new Set(['removed_field', 'renamed_field', 'path_changed', 'method_changed', 'type_changed', 'became_optional']);
const CONTRACT_REASONS: ReadonlySet<ImpactUncertainReason> = new Set(CONTRACT_UNCERTAIN_REASONS);

export interface ImpactAssessmentInput {
  readonly operations: readonly OperationDiff[];
  readonly citations: readonly Citation[];
  readonly uncertainReads: readonly UncertainReadFact[];
}

export interface ImpactAssessment {
  readonly changedElements: FieldChange[];
  readonly uncertainReasons: ImpactUncertainReason[];
}

/** The facts an assessment stores: the mapped operations' changes and why the impact is uncertain, if it is. */
export function assessImpact(input: ImpactAssessmentInput): ImpactAssessment {
  const changedElements: FieldChange[] = [];
  const contractReasons: ImpactUncertainReason[] = [];
  let otherChanges = false;
  for (const op of input.operations) {
    if (op.status === 'uncertain' && !contractReasons.includes(op.reason)) contractReasons.push(op.reason);
    if (op.status === 'diffed') {
      changedElements.push(...op.changes);
      otherChanges ||= op.otherChanges.length > 0;
    }
  }
  if (contractReasons.length > 0) return { changedElements, uncertainReasons: contractReasons };
  const breaking = changedElements.some((c) => BREAKING_KINDS.has(c.kind));
  const added = changedElements.some((c) => c.kind === 'added_field');
  const uncertainReasons: ImpactUncertainReason[] = [];
  if (breaking) {
    // "No reference found" never means "no impact" (INV-09).
    if (input.citations.length === 0) {
      if (input.uncertainReads.length > 0) uncertainReasons.push('uncited_read');
      uncertainReasons.push('no_reference_found');
    }
  } else if (!added || otherChanges) {
    uncertainReasons.push('no_verifiable_change');
  }
  return { changedElements, uncertainReasons };
}

/** What an assessment stores (design §4 `assessment`): enough to classify at read time. */
export interface StoredImpactFacts {
  readonly changedElements: ReadonlyArray<{ readonly kind: ChangeKind }>;
  readonly citationCount: number;
  readonly uncertainReasons: readonly ImpactUncertainReason[];
}

export interface Classified {
  readonly classification: Classification;
  /** null: no certainty label (Non-breaking, PC §4.5). */
  readonly certainty: Certainty | null;
}

export function classify(facts: StoredImpactFacts, prLabel: PrStateLabel): Classified {
  const uncertain: Classified = { classification: 'unknown', certainty: 'impact_uncertain' };
  if (facts.uncertainReasons.some((r) => CONTRACT_REASONS.has(r))) return uncertain;
  if (facts.changedElements.some((c) => BREAKING_KINDS.has(c.kind))) {
    if (facts.citationCount === 0) return { classification: 'potentially_breaking', certainty: 'impact_uncertain' };
    return { classification: prLabel === 'affects_main_merged' ? 'breaking' : 'potentially_breaking', certainty: 'cited' };
  }
  if (facts.uncertainReasons.includes('no_verifiable_change')) return uncertain;
  if (facts.changedElements.some((c) => c.kind === 'added_field')) return { classification: 'non_breaking', certainty: null };
  return uncertain;
}

/** The classification chip: an uncited breaking change reads "Impact uncertain"; neutral beside a closed or non-main PR (DR4-6). */
export function classificationChip(classified: Classified, prLabel: PrStateLabel): { label: LabelRef; tone: 'normal' | 'neutral' } {
  const text = ((): LabelRef => {
    switch (classified.classification) {
      case 'breaking':
        return label('classification.breaking');
      case 'potentially_breaking':
        return classified.certainty === 'cited' ? label('classification.potentially_breaking') : label('uncertainty.impact_uncertain');
      case 'non_breaking':
        return label('classification.non_breaking');
      case 'unknown':
        return label('classification.unknown');
    }
  })();
  return { label: text, tone: classificationTone(prLabel) };
}
