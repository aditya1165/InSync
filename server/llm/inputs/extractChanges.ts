// extract_changes input (Should; PC §4.6): the endpoint and the PR's backend hunks that match it, used
// only when no contract change is found. Hunks are h1, h2…; each line keeps its leading '+', '-' or
// ' ', which the validator uses to check `old` and `new`.
import type { HttpMethod } from '#shared/enums.ts';
import type { LlmInput } from '#shared/llm/schemas.ts';
import type { AliasTarget, BuiltInput } from './types.ts';

export interface ExtractChangesSource {
  readonly endpoint: { readonly method: HttpMethod; readonly path: string };
  readonly hunks: ReadonlyArray<{ readonly ref: string; readonly path: string; readonly lines: readonly string[] }>;
}

export function buildExtractChangesInput(source: ExtractChangesSource): BuiltInput<'extract_changes'> {
  const aliases = new Map<string, AliasTarget>();
  const input: LlmInput<'extract_changes'> = {
    endpoint: { method: source.endpoint.method, path: source.endpoint.path },
    hunks: source.hunks.map((h, i) => {
      const hunkId = `h${i + 1}`;
      aliases.set(hunkId, { kind: 'hunk', ref: h.ref });
      return { hunk_id: hunkId, path: h.path, lines: [...h.lines] };
    }),
  };
  return { task: 'extract_changes', input, aliases, pseudonyms: new Map() };
}
