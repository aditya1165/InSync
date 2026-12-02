// explain_impact input (plan §10 step 1; design §7 as amended by W5): rule-verified facts only. The
// PR's state and the rule classification are never part of it: both are derived at read time, so a
// merge alone needs no new explanation. The input is assembled field by field, so nothing else a caller
// passes can leak in. Citation and uncertain-read excerpts are the cited lines ± the configured context
// (config/rules.json citations.excerptContextLines; PC §4.6: ±10), each line prefixed with its number.
import type { ChangeKind, HttpMethod } from '#shared/enums.ts';
import type { LlmInput } from '#shared/llm/schemas.ts';
import type { AliasTarget, BuiltInput } from './types.ts';

export interface ChangedElementSource {
  /** The caller's own identity for the element; returned through the alias map. */
  readonly ref: string;
  readonly kind: ChangeKind;
  readonly old: string | null;
  readonly new: string | null;
}

export interface ImpactFacts {
  readonly endpoint: { readonly method: HttpMethod; readonly path: string };
  readonly component: { readonly name: string };
  readonly pr: { readonly number: number; readonly title: string };
  readonly changedElements: readonly ChangedElementSource[];
  /** A cited read access (rules/citations) and the file content at the pinned commit. */
  readonly citations: ReadonlyArray<{ readonly ref: string; readonly path: string; readonly startLine: number; readonly endLine: number; readonly content: string }>;
  /** A mention that couldn't be verified as a read ("Impact uncertain", uncited_read). */
  readonly uncertainReads: ReadonlyArray<{ readonly ref: string; readonly path: string; readonly line: number; readonly content: string }>;
}

export const prAlias = (number: number) => `pr-${number}`;

/** Lines `from`…`to` (1-based, inclusive) ± `context`, clipped to the file, as "<n>| <text>". */
export function excerpt(content: string, from: number, to: number, context: number): string {
  const lines = content.split('\n');
  const first = Math.max(1, from - context);
  const last = Math.min(lines.length, to + context);
  const out: string[] = [];
  for (let n = first; n <= last; n++) out.push(`${n}| ${lines[n - 1] ?? ''}`);
  return out.join('\n');
}

export function changedElementsInput(elements: readonly ChangedElementSource[], aliases: Map<string, AliasTarget>, prefix = 'e') {
  return elements.map((e, i) => {
    const id = `${prefix}${i + 1}`;
    aliases.set(id, { kind: 'changed_element', ref: e.ref });
    return { id, kind: e.kind, old: e.old, new: e.new };
  });
}

export function buildExplainImpactInput(facts: ImpactFacts, options: { readonly excerptContextLines: number }): BuiltInput<'explain_impact'> {
  const ctx = options.excerptContextLines;
  const aliases = new Map<string, AliasTarget>();
  const prId = prAlias(facts.pr.number);
  aliases.set(prId, { kind: 'pr', number: facts.pr.number });

  const input: LlmInput<'explain_impact'> = {
    endpoint: { method: facts.endpoint.method, path: facts.endpoint.path },
    component: { name: facts.component.name },
    pr: { id: prId, number: facts.pr.number, title: facts.pr.title },
    changed_elements: changedElementsInput(facts.changedElements, aliases),
    citations: facts.citations.map((c, i) => {
      const id = `c${i + 1}`;
      aliases.set(id, { kind: 'citation', ref: c.ref });
      return { id, path: c.path, start_line: c.startLine, end_line: c.endLine, excerpt: excerpt(c.content, c.startLine, c.endLine, ctx) };
    }),
    uncertain_reads: facts.uncertainReads.map((u, i) => {
      const id = `u${i + 1}`;
      aliases.set(id, { kind: 'uncertain_read', ref: u.ref });
      return { id, path: u.path, line: u.line, excerpt: excerpt(u.content, u.line, u.line, ctx) };
    }),
  };
  return { task: 'explain_impact', input, aliases, pseudonyms: new Map() };
}
