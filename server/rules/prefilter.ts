// The thread prefilter for extract_decisions in a catch-up (design §5 C6, V2-B). Pure.
// A thread qualifies only if a candidate PR or one of the task's known relevant PRs references it (DEC-n
// or permalink), it mentions one of those PRs by number, or it mentions a mapped endpoint path, an
// identifier changed by any of those PRs, or the component name.
import type { OperationRef } from './contractDiff.ts';
import { containsDecisionId, containsIdentifier, normalizePathTemplate, pathMentions } from './text.ts';

export interface PrefilterThread {
  readonly channelId: string;
  readonly rootTs: string;
  /** DEC-n when the thread already has a decision. */
  readonly decisionId: string | null;
  readonly messages: ReadonlyArray<{ readonly ts: string; readonly text: string }>;
}

export interface PrefilterPr {
  readonly number: number;
  readonly title: string;
  readonly body: string;
  readonly referencedThreads: ReadonlyArray<{ readonly channelId: string; readonly rootTs: string }>;
  readonly changedIdentifiers: readonly string[];
}

export interface PrefilterContext {
  /** The run's candidate PRs plus the task's already-known relevant PRs (capped in limits.json, K-15). */
  readonly prs: readonly PrefilterPr[];
  readonly endpoints: readonly OperationRef[];
  readonly componentNames: readonly string[];
}

export type PrefilterReason = 'pr_references_thread' | 'pr_mentions_decision' | 'thread_mentions_pr' | 'endpoint_path' | 'changed_identifier' | 'component_name';

const mentionsPrNumber = (text: string, n: number) =>
  new RegExp(`(?:(?<![\\w&])#\\s*|\\bPR\\s*#?\\s*|\\bpull request\\s*#?\\s*|/pulls?/)${n}(?![0-9])`, 'i').test(text);

export function prefilterThread(thread: PrefilterThread, context: PrefilterContext): { passes: boolean; reasons: PrefilterReason[] } {
  const text = thread.messages.map((m) => m.text).join('\n');
  const inThread = new Set([thread.rootTs, ...thread.messages.map((m) => m.ts)]);
  const reasons: PrefilterReason[] = [];
  if (context.prs.some((pr) => pr.referencedThreads.some((r) => r.channelId === thread.channelId && inThread.has(r.rootTs)))) reasons.push('pr_references_thread');
  if (thread.decisionId !== null && context.prs.some((pr) => containsDecisionId(`${pr.title}\n${pr.body}`, thread.decisionId!))) reasons.push('pr_mentions_decision');
  if (context.prs.some((pr) => mentionsPrNumber(text, pr.number))) reasons.push('thread_mentions_pr');
  const endpoints = new Set(context.endpoints.map((e) => normalizePathTemplate(e.pathTemplate)));
  if ([...pathMentions(text)].some((p) => endpoints.has(p))) reasons.push('endpoint_path');
  if (context.prs.some((pr) => pr.changedIdentifiers.some((id) => containsIdentifier(text, id)))) reasons.push('changed_identifier');
  if (context.componentNames.some((name) => containsIdentifier(text, name, true))) reasons.push('component_name');
  return { passes: reasons.length > 0, reasons };
}
