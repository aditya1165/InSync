// Derived link flags (design §4 `pr_link` notes; V5, X2, OV6-5, V12, DR4-1). Pure.
// WP2 implements; WP0 fixes the signature.
import type { LinkFlag, VisibleLinkState } from '#shared/enums.ts';

export interface LinkFlagInput {
  readonly state: VisibleLinkState;
  /** A materially different decision version replaced the one the link was decided on (V5). */
  readonly decisionChangedSinceDecided: boolean;
  readonly rejectedAtHeadSha: string | null;
  readonly currentHeadSha: string | null;
  /** The AI's latest judgment of this decided pair (ai_* columns; OV6-5). */
  readonly aiJudgment: {
    readonly onCurrentDecisionVersion: boolean;
    readonly judgedHeadSha: string | null;
    readonly scoresSuggestion: boolean;
  } | null;
  /** E present while S = unrelated: High with "signals disagree" (V12). */
  readonly explicitReferenceWithUnrelated: boolean;
}

/** In DR4-1's order: "Decision changed" before "PR changed since rejected"; "signals disagree" last. */
export function linkFlags(input: LinkFlagInput): LinkFlag[] {
  const flags: LinkFlag[] = [];
  const decided = input.state === 'confirmed' || input.state === 'rejected';
  if (decided && input.decisionChangedSinceDecided) flags.push('decision_changed');
  const ai = input.aiJudgment;
  if (
    input.state === 'rejected' &&
    input.rejectedAtHeadSha !== null &&
    input.currentHeadSha !== null &&
    input.currentHeadSha !== input.rejectedAtHeadSha &&
    ai !== null &&
    ai.onCurrentDecisionVersion &&
    ai.judgedHeadSha === input.currentHeadSha &&
    ai.scoresSuggestion
  ) {
    flags.push('pr_changed_since_rejected');
  }
  if (input.explicitReferenceWithUnrelated) flags.push('signals_disagree');
  return flags;
}
