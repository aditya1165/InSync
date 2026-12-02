// judge_link (PC §4.6): every decision_id and evidence ID is in the input (INV-04); one judgment per
// decision at most; the rationale within its limit. A decision the model left out is simply not judged
// (the pipeline treats it as skipped, UD-29).
import type { LlmInput, LlmOutput } from '#shared/llm/schemas.ts';
import { inputIds, issue, quote, unknownIds, type LlmOutputLimits, type ValidationIssue } from './common.ts';

type Output = LlmOutput<'judge_link'>;

export function checkJudgeLink(input: LlmInput<'judge_link'>, output: Output, limits: LlmOutputLimits) {
  const errors: ValidationIssue[] = [];
  const decisionIds = new Set(input.decisions.map((d) => d.decision_id));
  const allIds = inputIds(input);
  const seen = new Set<string>();

  for (const j of output.judgments) {
    errors.push(...unknownIds('decision_id', [j.decision_id], decisionIds), ...unknownIds('evidence_ids', j.evidence_ids, allIds));
    if (seen.has(j.decision_id)) errors.push(issue('duplicate_judgment', `${quote(j.decision_id)} is judged more than once`));
    seen.add(j.decision_id);
    if (j.rationale.length > limits.judgeLinkRationaleChars) {
      errors.push(issue('rationale_too_long', `rationale for ${quote(j.decision_id)} has ${j.rationale.length} characters; the limit is ${limits.judgeLinkRationaleChars}`));
    }
  }
  return { errors, notes: [] as ValidationIssue[], output };
}
