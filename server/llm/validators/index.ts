// LLM output validators (plan §10 step 4; A-1: they live in llm/, beside the gateway that retries on
// them). A result is accepted, possibly after a deterministic correction recorded as a note (the
// likely_agreed downgrade, dropped identifiers or changes), or rejected with its errors, which the
// gateway appends to the one retry. Limits come from config/rules.json `llmOutput`.
import type { LlmTask } from '#shared/enums.ts';
import { LLM_TASK_SCHEMAS, type LlmInput, type LlmOutput } from '#shared/llm/schemas.ts';
import { schemaIssues, type LlmOutputLimits, type ValidationIssue } from './common.ts';
import { checkExplainImpact } from './explainImpact.ts';
import { checkExtractChanges } from './extractChanges.ts';
import { checkExtractDecisions } from './extractDecisions.ts';
import { checkJudgeLink } from './judgeLink.ts';

export type { LlmOutputLimits, ValidationCode, ValidationIssue } from './common.ts';

export type ValidationResult<T extends LlmTask> =
  | { readonly ok: true; readonly output: LlmOutput<T>; readonly notes: readonly ValidationIssue[] }
  | { readonly ok: false; readonly errors: readonly ValidationIssue[] };

interface Checked {
  readonly errors: readonly ValidationIssue[];
  readonly notes: readonly ValidationIssue[];
  readonly output: unknown;
}

export function validateOutput<T extends LlmTask>(task: T, input: LlmInput<T>, output: unknown, limits: LlmOutputLimits, live = false): ValidationResult<T> {
  const parsed = LLM_TASK_SCHEMAS[task].output.safeParse(output);
  if (!parsed.success) return { ok: false, errors: schemaIssues(parsed.error) };

  let checked: Checked;
  switch (task) {
    case 'extract_decisions':
      checked = checkExtractDecisions(input as LlmInput<'extract_decisions'>, parsed.data as LlmOutput<'extract_decisions'>, limits, live);
      break;
    case 'explain_impact':
      checked = checkExplainImpact(input as LlmInput<'explain_impact'>, parsed.data as LlmOutput<'explain_impact'>, limits, live);
      break;
    case 'judge_link':
      checked = checkJudgeLink(input as LlmInput<'judge_link'>, parsed.data as LlmOutput<'judge_link'>, limits);
      break;
    case 'extract_changes':
      checked = checkExtractChanges(input as LlmInput<'extract_changes'>, parsed.data as LlmOutput<'extract_changes'>);
      break;
    default:
      throw new Error(`validateOutput: unknown task ${String(task)}`);
  }
  if (checked.errors.length > 0) return { ok: false, errors: checked.errors };
  return { ok: true, output: checked.output as LlmOutput<T>, notes: checked.notes };
}
