// extract_changes (Should; PC §4.6): `old` must appear on a removed ('-') line and `new` on an added
// ('+') line of the change's hunk; otherwise the change is dropped. A change must carry what its kind
// needs (removed: old; added: new; renamed, path and method changes: both).
import type { LlmInput, LlmOutput } from '#shared/llm/schemas.ts';
import { issue, quote, type ValidationIssue } from './common.ts';

type Output = LlmOutput<'extract_changes'>;
type Change = Output['changes'][number];

const needs = (kind: Change['kind']) => ({ old: kind !== 'added_field', new: kind !== 'removed_field' });

export function checkExtractChanges(input: LlmInput<'extract_changes'>, output: Output) {
  const hunks = new Map(input.hunks.map((h) => [h.hunk_id, h.lines]));
  const notes: ValidationIssue[] = [];
  // A blank value would be "included" in every line, so it never counts as found (the frozen schema
  // allows empty strings).
  const onLine = (lines: readonly string[], sign: '+' | '-', text: string) =>
    text.trim().length > 0 && lines.some((l) => l.startsWith(sign) && l.slice(1).includes(text.trim()));

  const changes = output.changes.filter((c) => {
    const lines = hunks.get(c.hunk_id);
    const need = needs(c.kind);
    const ok =
      lines !== undefined &&
      (c.old !== null || c.new !== null) &&
      (c.old === null ? !need.old : onLine(lines, '-', c.old)) &&
      (c.new === null ? !need.new : onLine(lines, '+', c.new));
    if (!ok) notes.push(issue('dropped_change', `${c.kind} in ${quote(c.hunk_id)} is not supported by its hunk's removed and added lines`));
    return ok;
  });
  return { errors: [] as ValidationIssue[], notes, output: { changes } satisfies Output };
}
