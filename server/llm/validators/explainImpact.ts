// explain_impact (PC §4.6 as amended by design §7 and W5): cited_ids ⊆ input and at least one (INV-04,
// NFR-TR-02); at most N sentences and C characters; no identifier-like token absent from the input; no
// PR-state or classification wording; next_actions from the fixed list (schema), duplicates removed.
import type { LlmInput, LlmOutput } from '#shared/llm/schemas.ts';
import { identifierTokens, inputIds, inputText, issue, quote, sentenceCount, unknownIds, w5Issues, type LlmOutputLimits, type ValidationIssue } from './common.ts';

type Output = LlmOutput<'explain_impact'>;

export function checkExplainImpact(input: LlmInput<'explain_impact'>, output: Output, limits: LlmOutputLimits, live = false) {
  const errors: ValidationIssue[] = [];
  const notes: ValidationIssue[] = [];
  const text = output.explanation;

  errors.push(...unknownIds('cited_ids', output.cited_ids, inputIds(input)));
  if (output.cited_ids.length === 0) errors.push(issue('no_citation', 'cited_ids must name at least one ID from the data block'));
  if (text.length > limits.explainImpactChars) {
    errors.push(issue('explanation_too_long', `explanation has ${text.length} characters; the limit is ${limits.explainImpactChars}`));
  }
  const sentences = sentenceCount(text);
  if (sentences > limits.explainImpactSentences) {
    errors.push(issue('too_many_sentences', `explanation has ${sentences} sentences; the limit is ${limits.explainImpactSentences}`));
  }
  const corpus = inputText(input);
  for (const token of identifierTokens(text)) {
    if (!corpus.includes(token)) errors.push(issue('unknown_identifier', `${quote(token)} does not appear in the data block`));
  }
  errors.push(...w5Issues(text));

  const nextActions = [...new Set(output.next_actions)];
  if (nextActions.length < output.next_actions.length) notes.push(issue('deduplicated_next_actions', 'next_actions listed an action twice'));

  let checked: Output = { ...output, next_actions: nextActions };
  // Describe only the change and verified current reads for single-field changes.
  if (live && errors.length === 0 && input.changed_elements.length === 1) {
    const change = input.changed_elements[0]!;
    if (change.kind === 'added_field' && change.new && !input.citations.length) {
      const explanation = `The API response adds ${change.new}.`;
      if (explanation.length <= limits.explainImpactChars) {
        return { errors, notes, output: { ...checked, explanation, cited_ids: [change.id] } };
      }
    }
    const citation = change.old && input.citations.find((candidate) => candidate.excerpt.split('\n').some((line) => {
      const match = /^(\d+)\| (.*)$/.exec(line);
      return match && Number(match[1]) >= candidate.start_line && Number(match[1]) <= candidate.end_line
        && match[2]!.split(/[^\w$]+/).includes(change.old!);
    }));
    if (citation && (change.kind === 'renamed_field' || change.kind === 'removed_field')) {
      const addition = change.new ? ` The response adds ${change.new}.` : '';
      const explanation = `The component reads ${change.old}, which the API response removes.${addition}`;
      if (explanation.length <= limits.explainImpactChars && sentenceCount(explanation) <= limits.explainImpactSentences) {
        checked = { ...checked, explanation, cited_ids: [change.id, citation.id] };
      }
    }
  }
  return { errors, notes, output: checked };
}
