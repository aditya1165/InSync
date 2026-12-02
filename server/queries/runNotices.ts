import type { RunNotice } from '#shared/dto/runs.ts';
import type { PartialReason } from '#shared/enums.ts';
import { label } from '#shared/vocabulary.ts';

const partialLabels = {
  slack_unreachable: 'partial.slack_unreachable',
  github_unreachable: 'partial.github_unreachable',
  slack_history_too_long: 'partial.slack_history_too_long',
  newer_results_arrived: 'partial.newer_results',
  decision_analysis_incomplete: 'partial.decision_analysis_incomplete',
} as const;

export function partialNotice(reasons: readonly PartialReason[], nextCatchupFrom: string | null): RunNotice {
  const lines = reasons.map((reason) => label(partialLabels[reason]));
  if (nextCatchupFrom) lines.push(label('partial.nothing_skipped', { date: nextCatchupFrom.slice(0, 10) }));
  return { kind: 'partial', reasons: [...reasons], nextCatchupFrom, lines };
}
