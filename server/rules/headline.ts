// The link headline (PC §4.5 + design §6 K-5; FR-DL-08). Pure.
// Not human-Confirmed: "Possible match — not verified" + "Not a confirmed connection", whatever the
// confidence. Confirmed: Low shows "Possible match — not verified". Confirmed on an older version with a
// materially newer current one: "Decision changed since confirmed: check this link" (K-5).
import type { HumanStatus, LinkConfidence } from '#shared/enums.ts';
import { label, type LabelRef } from '#shared/vocabulary.ts';

export interface HeadlineInput {
  readonly humanStatus: HumanStatus | null;
  /** The decision's current version is materially newer than the one its human status binds to. */
  readonly currentIsMateriallyNewer: boolean;
  /** The shared score; null for a user-created link. */
  readonly confidence: LinkConfidence | null;
}

export function linkHeadline(input: HeadlineInput): LabelRef[] {
  if (input.humanStatus === 'confirmed' && input.currentIsMateriallyNewer) return [label('link.headline_decision_changed')];
  if (input.humanStatus !== 'confirmed') return [label('uncertainty.possible_match'), label('uncertainty.not_confirmed_connection')];
  return input.confidence === 'low' ? [label('uncertainty.possible_match')] : [];
}
