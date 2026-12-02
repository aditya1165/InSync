import type { ImpactUncertainReason } from '#shared/enums.ts';
import { createHash } from 'node:crypto';
import { canonicalJson } from '#shared/canonical.ts';
import { buildExplainImpactInput } from '../llm/inputs/explainImpact.ts';
import { applyDroppedExplanation, cardIdFor } from '../queries/cards.ts';
import type { AssessmentSuggestion } from '../commands/pipeline-api.ts';
import type { TaskComponent } from '../queries/api.ts';
import { hasPullRevisions, type FileAtRef, type PullSummary } from '../sources/ports.ts';
import { findCitations } from '../rules/citations.ts';
import { assessImpact } from '../rules/classification.ts';
import { citableEndpoints, citableFields, changedIdentifiers, contractDiff, contractDiffDigest, diffOperation, hunkDigest, operationChanged } from '../rules/contractDiff.ts';
import { factKey } from '../rules/factKey.ts';
import { effectiveRulesVersion } from '../rules/rulesVersion.ts';
import { relevance } from '../rules/relevance.ts';
import { componentSubject, prSubject } from '../rules/subjects.ts';
import { pullKey } from '../sources/cache.ts';
import { classifySourceError } from '../sources/errors.ts';
import { prFingerprint } from '../sources/fingerprints.ts';
import { observeComponent, observePull } from '../sources/subjects.ts';
import { observe, publish, type PipelineDeps } from './context.ts';
import type { ActiveRun } from './runs.ts';

export async function loadPull(deps: PipelineDeps, run: ActiveRun, number: number, summary?: PullSummary) {
  const cacheKey = pullKey(number);
  const cached = deps.cache.pulls.get(cacheKey);
  const subject = prSubject(number);
  const listed = summary && hasPullRevisions(summary) && cached?.patchVerified
    && deps.queries.getCurrentObservation(subject)?.fingerprint === prFingerprint(summary, cached.files) ? summary : undefined;
  const observation = await observe(deps, run, subject, () =>
    observePull(deps.github, number, {
      workspaceDomain: deps.sources.slack.workspaceDomain, ...(cached ? { cached } : {}),
      ...(listed ? { listed } : {}),
    }), {
    include: (value) => {
      const changed = value.kind === 'failed' ? value.code === 'pr_changed_during_read'
        : run.snapshot.kind === 'catchup' && value.pull.updatedAt > run.snapshot.window.until;
      if (changed) run.reasons.add('newer_results_arrived');
      return !changed;
    },
  });
  if (!observation) return null;
  const { value, observationNo } = observation;
  deps.cache.pulls.set(cacheKey, { pull: value.pull, files: value.files });
  const path = deps.sources.github.contractPath;
  const file = value.files.find((entry) => entry.path === path || entry.previousPath === path) ?? null;
  let contract: Awaited<ReturnType<PipelineDeps['github']['getFileAtRef']>> = null;
  let diff;
  try {
    if (file !== null && file.status !== 'removed') {
      const previous = value.pull.baseSha !== undefined ? cached?.contract : undefined;
      contract = previous?.ref === value.pull.headSha && previous.path === file.path
        ? previous : await deps.github.getFileAtRef(file.path, value.pull.headSha);
    }
    diff = await contractDiff({ file, headText: contract?.content ?? null });
  } catch (error) {
    if (classifySourceError(error) === null) throw error;
    run.reasons.add('github_unreachable');
    diff = { status: 'uncertain', reason: 'patch_missing', externalRefs: [] } as const;
  }
  run.check();
  if (deps.queries.getCurrentObservation(subject)?.observationNo === observationNo) {
    deps.cache.pulls.set(cacheKey, {
      pull: value.pull, files: value.files, ...(contract ? { contract } : {}),
      ...(diff.status !== 'uncertain' ? { patchVerified: true } : {}),
    });
  }
  return { ...value, observationNo, diff };
}
export type AnalyzedPull = NonNullable<Awaited<ReturnType<typeof loadPull>>>;

export async function loadComponent(deps: PipelineDeps, run: ActiveRun, component: TaskComponent) {
  const subject = componentSubject(component.id);
  const cached = deps.mode === 'live' ? deps.cache.components.get(component.id) : undefined;
  const observation = await observe(deps, run, subject, () => observeComponent(deps.github, component.paths, cached));
  if (!observation) return null;
  const { value, observationNo } = observation;
  const captured = [{ subject, observationNo }];
  if (value.missingPaths.length > 0) {
    publish(deps, run, { mappingsOutdated: [{ componentId: component.id, reason: 'Mapped path is missing at the default branch head.' }] }, captured);
  }
  const files: FileAtRef[] = [];
  for (const entry of value.files) {
    run.check();
    if (entry.blobSha === null) continue;
    try {
      const previous = cached?.headSha === value.headSha ? cached.files.find((file) => file.path === entry.path) : undefined;
      const file = previous ?? await deps.github.getFileAtRef(entry.path, value.headSha);
      if (!file || file.blobSha !== entry.blobSha) {
        run.reasons.add('github_unreachable');
        return null;
      }
      files.push(file);
    } catch (error) {
      if (classifySourceError(error) === null) throw error;
      run.reasons.add('github_unreachable');
      return null;
    }
  }
  run.check();
  if (deps.mode === 'live' && deps.queries.getCurrentObservation(subject)?.observationNo === observationNo) {
    deps.cache.components.set(component.id, { headSha: value.headSha, paths: component.paths, files });
  }
  const inputSignature = createHash('sha256').update(canonicalJson({
    fingerprint: value.fingerprint,
    mappingVersion: component.mappingVersion,
    rulesVersion: effectiveRulesVersion(deps.rules),
    promptVersion: deps.llm.prompts.explain_impact.version,
    model: deps.llm.model,
  })).digest('hex');
  return { component, headSha: value.headSha, files, captured, missingPaths: value.missingPaths, inputSignature };
}
export type AnalyzedComponent = NonNullable<Awaited<ReturnType<typeof loadComponent>>>;

export function matchImpact(pull: AnalyzedPull, files: AnalyzedComponent) {
  const { component } = files;
  const operations = component.endpoints.map((endpoint) => diffOperation(pull.diff, endpoint));
  const citations = new Map<string, ReturnType<typeof findCitations>['citations'][number]>();
  const uncertainReads = new Map<string, ReturnType<typeof findCitations>['uncertainReads'][number]>();
  const changes = operations.flatMap((op, index) => {
    if (op.status !== 'diffed') return [];
    const found = findCitations({
      files: files.files, componentSha: files.headSha,
      responseIdentifiers: component.endpoints[index]!.responseIdentifiers,
      fields: citableFields(op.changes), endpoints: citableEndpoints([op]),
    });
    for (const citation of found.citations) citations.set(JSON.stringify([citation.field, citation.ref]), citation);
    for (const read of found.uncertainReads) uncertainReads.set(JSON.stringify([read.field, read.ref]), read);
    return op.changes.map((change) => ({
      ...change,
      ref: { kind: 'contract_op' as const, sha: pull.pull.headSha, method: op.operation.method, path: op.operation.pathTemplate },
    }));
  });
  const label = relevance({
    pr: { ...pull.pull, files: pull.files }, component: { ...component, sources: files.files },
    contract: { status: pull.diff.status, mappedOperationChanged: operations.some(operationChanged) },
    changedIdentifiers: changedIdentifiers(pull.diff),
    mappingVerified: component.verified && files.missingPaths.length === 0, llmFallbackOnly: false,
  });
  if (label.label === 'excluded') return null;
  const endpoint = (operations.find(operationChanged) ?? operations[0])?.operation;
  if (!endpoint) return null;
  return { pull, files, operations, endpoint, relevance: label, changes, citations: [...citations.values()], uncertainReads: [...uncertainReads.values()] };
}
export type ImpactMatch = NonNullable<ReturnType<typeof matchImpact>>;

export async function draftImpact(deps: PipelineDeps, run: ActiveRun, match: ImpactMatch) {
  run.check();
  const { pull, files, endpoint, operations, changes, citations, uncertainReads } = match;
  const pr = pull.pull;
  const component = files.component;
  const key = factKey({
    contractDiffDigest: contractDiffDigest(operations), hunkDigest: hunkDigest(pull.diff),
    componentBlobShas: files.files, mappingVersion: component.mappingVersion, rulesVersion: effectiveRulesVersion(deps.rules),
  });
  const facts = assessImpact({ operations, citations, uncertainReads });
  const reasons: ImpactUncertainReason[] = [...facts.uncertainReasons];
  const built = buildExplainImpactInput({
    endpoint: { method: endpoint.method, path: endpoint.pathTemplate }, component, pr,
    changedElements: changes.map((change, i) => ({ ...change, ref: String(i) })),
    citations: citations.map((citation, i) => ({ ...citation, ref: String(i), content: files.files.find((f) => f.path === citation.path)!.content })),
    uncertainReads: uncertainReads.map((read, i) => ({ ...read, ref: String(i), content: files.files.find((f) => f.path === read.path)!.content })),
  }, deps.rules.citations);
  const prepared = deps.llm.prepare(built);
  const existing = deps.queries.getReadyAssessment(pr.number, component.id, key);
  const reusable = existing?.hasExplanation && existing.promptVersion === prepared.promptVersion && existing.model === prepared.model;
  const projection = () => {
    run.snapshot.cards = deps.queries.getCards(run.personaId, run.snapshot.taskId!, run.cardIds, deps.clock.now())
      .map((card) => applyDroppedExplanation(card, run.droppedExplanations));
  };
  const show = (id: number) => {
    run.cardIds.push(cardIdFor(pr.number, component.id));
    run.assessmentIds.push(id);
    projection();
  };
  const assessment: AssessmentSuggestion = {
    prNumber: pr.number, componentId: component.id, factKey: key, prHeadSha: pr.headSha,
    mappingVersion: component.mappingVersion, status: 'ready',
    relevance: { label: match.relevance.label, signals: match.relevance.signals }, changedElements: changes, citations,
    uncertainReads, uncertainReasons: reasons, explanation: null, nextActions: [],
    promptVersion: prepared.promptVersion, model: prepared.model, prObservationNo: pull.observationNo,
  };
  let staged: number | undefined;
  if (!reusable && !existing) {
    const result = publish(deps, run, { assessments: [assessment] }, files.captured);
    if (!result) return;
    staged = result.assessmentIds[0]!;
    show(staged);
  }
  const result = reusable ? null : await deps.llm.call(built, { runId: run.snapshot.runId, signal: run.controller.signal });
  run.check();
  if (result?.status === 'budget_paused') {
    run.budgetPaused();
    reasons.push('budget_paused');
  }
  if (result?.status === 'failed') reasons.push('explanation_invalid');
  const out = result?.status === 'ok' ? result.output : null;
  const applied = publish(deps, run, { assessments: [{
    ...assessment,
    inputSignature: files.inputSignature,
    status: result?.status === 'failed' ? 'failed' : 'ready',
    uncertainReasons: reasons, explanation: out?.explanation ?? null, nextActions: out?.next_actions ?? [],
  }] }, files.captured);
  if (!applied && staged !== undefined) run.droppedExplanations.add(staged);
  if (staged !== undefined) projection();
  else if (applied) show(applied.assessmentIds[0]!);
}
