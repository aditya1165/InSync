// Read-time PR-state labels (design §6, UD-27, X8, FR-IE-12) and the DR4-6 neutral tone. Pure.
// Derived from the current PR observation's pr_state and base_ref, never stored (OV5-10), so a merge
// changes the label without re-opening a review.
import type { PrState, PrStateLabel } from '#shared/enums.ts';
import { label, type LabelRef } from '#shared/vocabulary.ts';

export interface PrStateInput {
  readonly prState: PrState;
  /** The branch the PR targets or was merged into (the current PR observation's base_ref). */
  readonly baseRef: string;
  readonly defaultBranch: string;
}

/** "Affects main" only for a merge into the default branch; a release-branch merge is "not main". */
export function prStateLabel(input: PrStateInput): PrStateLabel {
  switch (input.prState) {
    case 'open':
    case 'draft':
      return 'may_affect_open';
    case 'closed':
      return 'closed_not_merged';
    case 'merged':
      return input.baseRef === input.defaultBranch ? 'affects_main_merged' : 'merged_not_main';
  }
}

export function prStateLabelRef(input: PrStateInput): LabelRef {
  const state = prStateLabel(input);
  switch (state) {
    case 'may_affect_open':
      return label('pr_state.may_affect_open');
    case 'affects_main_merged':
      return label('pr_state.affects_main_merged');
    case 'closed_not_merged':
      return label('pr_state.closed_not_merged');
    case 'merged_not_main':
      return label('pr_state.merged_not_main', { branch: input.baseRef });
  }
}

/** DR4-6: beside a closed or non-main PR the classification chip keeps its text but renders neutral. */
export function classificationTone(state: PrStateLabel): 'normal' | 'neutral' {
  return state === 'closed_not_merged' || state === 'merged_not_main' ? 'neutral' : 'normal';
}
