// Relevance of a PR to a task's component (PC §4.5 as amended by design §6; FR-CU-02/03/05, FR-DM-08). Pure.
//
// Signals: contract_change (the PR changes a mapped operation), endpoint_ref (the diff, title or body
// mentions a mapped endpoint path, compared as normalized templates), component_ref (the title, body or
// diff mentions the component's name or file path), field_overlap (a changed identifier appears in the
// component's source, exact search). High = contract_change, or endpoint_ref and field_overlap; Medium =
// endpoint_ref or component_ref; otherwise Excluded (S-4 noise). A relevant PR is "Relevance uncertain"
// when the mapping isn't verified, the contract couldn't be diffed (only metadata hints at it), or the
// changes came only from the LLM fallback.
import { RELEVANCE_SIGNALS, type RelevanceLabel, type RelevanceSignal } from '#shared/enums.ts';
import { label, type LabelRef } from '#shared/vocabulary.ts';
import type { OperationRef } from './contractDiff.ts';
import { containsIdentifier, containsRepoPath, normalizePathTemplate, patchChangedLines, pathMentions } from './text.ts';

export interface RelevanceInput {
  readonly pr: { readonly title: string; readonly body: string; readonly files: ReadonlyArray<{ readonly path: string; readonly patch: string | null }> };
  readonly component: {
    readonly name: string;
    readonly paths: readonly string[];
    readonly endpoints: readonly OperationRef[];
    /** The component's files at default-branch head (for field_overlap). */
    readonly sources: ReadonlyArray<{ readonly path: string; readonly content: string }>;
  };
  /** The PR's contract diff status, and whether any of the component's mapped operations changed. */
  readonly contract: { readonly status: 'untouched' | 'uncertain' | 'diffed'; readonly mappedOperationChanged: boolean };
  /** Identifiers the PR changed (contract field names, or extract_changes output). */
  readonly changedIdentifiers: readonly string[];
  /** verified_version = mapping_version and not outdated (mappingStatus.isMappingVerified). */
  readonly mappingVerified: boolean;
  /** The changes came only from the extract_changes LLM fallback. */
  readonly llmFallbackOnly: boolean;
}

export type RelevanceUncertainty = 'mapping_not_verified' | 'contract_uncertain' | 'llm_fallback_only';

export interface RelevanceResult {
  readonly label: RelevanceLabel;
  readonly signals: RelevanceSignal[];
  readonly uncertainty: RelevanceUncertainty[];
}

export function relevance(input: RelevanceInput): RelevanceResult {
  const { pr, component } = input;
  const meta = `${pr.title}\n${pr.body}`;
  const diff = pr.files.flatMap((f) => (f.patch === null ? [] : patchChangedLines(f.patch))).join('\n');
  const endpoints = new Set(component.endpoints.map((e) => normalizePathTemplate(e.pathTemplate)));
  const mentionsEndpoint = (text: string) => [...pathMentions(text)].some((p) => endpoints.has(p));

  const present: Record<RelevanceSignal, boolean> = {
    contract_change: input.contract.status === 'diffed' && input.contract.mappedOperationChanged,
    endpoint_ref: mentionsEndpoint(meta) || mentionsEndpoint(diff),
    component_ref:
      containsIdentifier(meta, component.name, true) ||
      containsIdentifier(diff, component.name, true) ||
      // A mapped path is a file or a directory: a PR file matches it exactly or lies under it.
      pr.files.some((f) => component.paths.some((p) => f.path === p || f.path.startsWith(`${p.replace(/\/+$/, '')}/`))) ||
      component.paths.some((p) => containsRepoPath(meta, p) || containsRepoPath(diff, p)),
    field_overlap: input.changedIdentifiers.some((id) => component.sources.some((s) => containsIdentifier(s.content, id))),
  };
  const signals = RELEVANCE_SIGNALS.filter((s) => present[s]);
  const base: RelevanceLabel =
    present.contract_change || (present.endpoint_ref && present.field_overlap)
      ? 'high'
      : present.endpoint_ref || present.component_ref
        ? 'medium'
        : 'excluded';
  if (base === 'excluded') return { label: 'excluded', signals, uncertainty: [] };

  const uncertainty: RelevanceUncertainty[] = [];
  if (!input.mappingVerified) uncertainty.push('mapping_not_verified');
  if (input.contract.status === 'uncertain') uncertainty.push('contract_uncertain');
  if (input.llmFallbackOnly) uncertainty.push('llm_fallback_only');
  return { label: uncertainty.length > 0 ? 'relevance_uncertain' : base, signals, uncertainty };
}

export function relevanceLabelRef(value: RelevanceLabel): LabelRef {
  switch (value) {
    case 'high':
      return label('relevance.high');
    case 'medium':
      return label('relevance.medium');
    case 'relevance_uncertain':
      return label('uncertainty.relevance_uncertain');
    case 'excluded':
      return label('relevance.excluded');
  }
}
