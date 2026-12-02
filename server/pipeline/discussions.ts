import type { EvidenceRole } from '#shared/enums.ts';
import { label } from '#shared/vocabulary.ts';
import type { DecisionReading, LinkJudgment } from '../commands/pipeline-api.ts';
import { buildExtractDecisionsInput } from '../llm/inputs/extractDecisions.ts';
import { buildJudgeLinkInput } from '../llm/inputs/judgeLink.ts';
import { changedIdentifiers, changedOperations, diffOperation } from '../rules/contractDiff.ts';
import { endpointOverlapSignal, explicitReferenceSignal, linkConfidence, timingSignal } from '../rules/confidence.ts';
import { prefilterThread } from '../rules/prefilter.ts';
import { threadSubject } from '../rules/subjects.ts';
import { containsIdentifier, pathMentions } from '../rules/text.ts';
import { threadKey } from '../sources/cache.ts';
import { isoToSlackTs, slackTsToIso } from '../sources/slackTime.ts';
import type { SlackReplyWindow } from '../sources/ports.ts';
import { observeThread, type ThreadObservation } from '../sources/subjects.ts';
import { observe, publish, settleAll, type PipelineDeps } from './context.ts';
import { repliesInWindow, type Discovery } from './discovery.ts';
import type { AnalyzedPull } from './impact.ts';
import type { ActiveRun } from './runs.ts';

interface StartedThreadRead {
  readonly whole: boolean;
  readonly expected: ReturnType<PipelineDeps['queries']['getCurrentObservation']>;
  readonly result: PromiseSettledResult<ThreadObservation>;
}

async function loadThread(
  deps: PipelineDeps, run: ActiveRun, channelId: string, rootTs: string,
  options: { affectsWindow: boolean; onDeleted: () => void; replyWindow?: SlackReplyWindow; include: (value: ThreadObservation) => boolean },
  started?: StartedThreadRead,
) {
  const { replyWindow } = options;
  const prepared = started?.whole === !replyWindow ? started : undefined;
  const result = await observe(deps, run, threadSubject(channelId, rootTs), async () => {
    if (prepared) {
      const loaded = prepared.result;
      if (loaded.status === 'rejected') throw loaded.reason;
      return loaded.value;
    }
    return observeThread(deps.slack, channelId, rootTs, { maxPages: deps.limits.slack.pageCapPerRun, ...(replyWindow ? { replyWindow } : {}) });
  }, { ...options, ...(prepared ? { expected: prepared.expected } : {}) });
  if (!result) return null;
  const key = threadKey(channelId, rootTs);
  deps.cache.threads.set(key, result.value.messages);
  if (replyWindow) deps.cache.wholeThreads.delete(key);
  else deps.cache.wholeThreads.set(key, true);
  return { channelId, rootTs, ...result.value, observationNo: result.observationNo, affectsWindow: options.affectsWindow };
}
type ReadThread = NonNullable<Awaited<ReturnType<typeof loadThread>>>;

function planThreadReads(
  deps: PipelineDeps,
  run: ActiveRun,
  discovery: Discovery,
  knownAtAdmission: ReturnType<PipelineDeps['queries']['getKnownDecisionThreads']>,
  refs: readonly { channelId: string; rootTs: string }[] = [],
) {
  const allowed = new Set(deps.sources.slack.channels.filter((ch) => ch.whitelisted).map((ch) => ch.id));
  const window = new Map<string, { channelId: string; rootTs: string }>();
  for (const item of [...discovery.threads, ...refs]) {
    if (allowed.has(item.channelId)) window.set(threadKey(item.channelId, item.rootTs), item);
  }
  const known = knownAtAdmission.filter((thread) => allowed.has(thread.channelId));
  const exceptions = new Set([...known, ...refs].map(({ channelId, rootTs }) => threadKey(channelId, rootTs)));
  const { since, until } = run.snapshot.window;
  const replyWindow = { since: isoToSlackTs(since), before: isoToSlackTs(until) };
  const olderRoots = new Set(discovery.threads.filter((thread) => !thread.createdInWindow).map(({ channelId, rootTs }) => threadKey(channelId, rootTs)));
  const ordered = [...window.values()].sort((a, b) => a.rootTs.localeCompare(b.rootTs) || a.channelId.localeCompare(b.channelId));
  ordered.push(...known.filter((thread) => !window.has(threadKey(thread.channelId, thread.rootTs))).slice(0, deps.limits.slack.knownThreadBudget));
  return { window, known, exceptions, replyWindow, olderRoots, ordered };
}

/**
 * Begin only the thread reads already within scope from Slack discovery or a known decision.
 * The run installs observations later using the compare-and-swap state captured here.
 */
export async function startDiscussionReads(
  deps: PipelineDeps, run: ActiveRun, discovery: Discovery,
  known: ReturnType<PipelineDeps['queries']['getKnownDecisionThreads']>,
): Promise<ReadonlyMap<string, StartedThreadRead>> {
  run.check();
  const { ordered, exceptions, replyWindow } = planThreadReads(deps, run, discovery, known);
  const entries = await settleAll(ordered.map(async ({ channelId, rootTs }) => {
    const key = threadKey(channelId, rootTs);
    const whole = exceptions.has(key);
    const expected = deps.queries.getCurrentObservation(threadSubject(channelId, rootTs));
    const read = observeThread(deps.slack, channelId, rootTs, {
      maxPages: deps.limits.slack.pageCapPerRun, ...(whole ? {} : { replyWindow }),
    });
    const [result] = await Promise.allSettled([read] as const);
    return [key, { whole, expected, result }] as const;
  }));
  return new Map(entries);
}

export async function readDiscussions(
  deps: PipelineDeps,
  run: ActiveRun,
  discovery: Discovery,
  knownAtAdmission: ReturnType<PipelineDeps['queries']['getKnownDecisionThreads']>,
  refs: readonly { channelId: string; rootTs: string }[] = [],
  started?: ReadonlyMap<string, StartedThreadRead>,
) {
  run.check();
  if (discovery.capped) run.reasons.add('slack_history_too_long');
  if (discovery.unreadable.length > 0) {
    run.reasons.add('slack_unreachable');
    if (run.snapshot.kind === 'scan') {
      const channels = [...discovery.unreadable];
      run.snapshot.notices.push({ kind: 'channels_unreadable', channels, label: label('decisions.channels_unreadable', { channels: channels.join(', ') }) });
    }
  }
  const { window, known, exceptions, replyWindow, olderRoots, ordered } = planThreadReads(deps, run, discovery, knownAtAdmission, refs);
  const { since, until } = run.snapshot.window;
  const refreshed = new Set<string>();
  const reads = await settleAll(ordered.map(async ({ channelId, rootTs }) => {
    const key = threadKey(channelId, rootTs);
    const thread = await loadThread(deps, run, channelId, rootTs, {
      affectsWindow: window.has(key),
      ...(exceptions.has(key) ? {} : { replyWindow }),
      onDeleted: () => refreshed.add(key),
      include: (read) => read.kind !== 'observed' || exceptions.has(key) || !olderRoots.has(key) || repliesInWindow(read.messages, since, until).length > 0,
    }, started?.get(key));
    if (thread) refreshed.add(key);
    return thread;
  }));
  const threads = reads.filter((thread): thread is ReadThread => thread !== null && thread.messages.length > 0);
  const count = known.filter((thread) => refreshed.has(threadKey(thread.channelId, thread.rootTs))).length;
  const { coverage } = run.snapshot;
  if (discovery.coverageSince && !run.reasons.has('slack_unreachable')) {
    coverage.slackThreadsSince = discovery.coverageSince;
    coverage.labels.push(label('catchup.slack_coverage', { date: discovery.coverageSince.slice(0, 10) }));
  }
  if (known.length > 0) coverage.knownThreads = { refreshed: count, total: known.length };
  if (count < known.length) coverage.labels.push(label('catchup.known_threads', { refreshed: count, total: known.length }));
  return threads;
}

export async function extractDiscussions(
  deps: PipelineDeps, run: ActiveRun, threads: readonly ReadThread[],
  filter?: Parameters<typeof prefilterThread>[1],
) {
  const observed = new Map(threads.map((thread) => [threadKey(thread.channelId, thread.rootTs), thread]));
  const identifiers = new Map<string, readonly string[]>();
  const previous = new Map(deps.queries.getCurrentDecisionVersions().map((version) => [threadKey(version.channelId, version.rootTs), version]));
  let found = 0;
  for (const thread of threads) {
    run.check();
    const key = threadKey(thread.channelId, thread.rootTs);
    const prior = previous.get(key);
    if (filter && !prefilterThread({ ...thread, decisionId: prior?.decisionId ?? null }, filter).passes) continue;
    // A Catch-up can reuse a confirmed reading on the same source revision and prompt.
    if (filter && deps.mode === 'live' && prior?.confirmedObservationNo === thread.observationNo && prior.promptVersion === deps.llm.prompts.extract_decisions.version) continue;
    const built = buildExtractDecisionsInput(thread);
    const result = await deps.llm.call(built, { runId: run.snapshot.runId, signal: run.controller.signal });
    run.check();
    if (result.status === 'budget_paused') {
      run.budgetPaused();
      if (thread.affectsWindow) run.retainWindow = true;
    }
    if (result.status === 'failed' && result.reason !== 'missing_fixture' && thread.affectsWindow) run.reasons.add('decision_analysis_incomplete');
    if (result.status !== 'ok') continue;
    for (const candidate of result.output.candidates) {
      const evidence = new Map<string, DecisionReading['evidence'][number]>();
      const cite = (id: string, role: EvidenceRole) => {
        const target = built.aliases.get(id);
        if (target?.kind !== 'message') return;
        const digest = thread.messageDigests[target.ts];
        if (digest !== undefined) evidence.set(`${target.ts}:${role}`, { ts: target.ts, role, digest });
      };
      cite(candidate.proposal_msg_id, 'proposal');
      for (const id of candidate.agreement_msg_ids) cite(id, id === candidate.proposal_msg_id ? 'reaction' : 'agreement');
      for (const id of candidate.change_msg_ids) cite(id, 'change');
      const applied = publish(deps, run, { decisionReadings: [{
        channelId: thread.channelId, rootTs: thread.rootTs, summary: candidate.summary, aiStatus: candidate.status,
        evidence: [...evidence.values()], promptVersion: result.promptVersion, threadObservationNo: thread.observationNo,
      }] });
      if (applied) {
        identifiers.set(key, candidate.mentioned_identifiers);
        found++;
      }
    }
  }
  return { observed, identifiers, found };
}

export async function judgeDiscussions(
  deps: PipelineDeps, run: ActiveRun, pulls: readonly AnalyzedPull[], extraction: Awaited<ReturnType<typeof extractDiscussions>>,
  selectedVersions?: ReadonlySet<number>,
) {
  const versions = deps.queries.getCurrentDecisionVersions();
  const judgments: Promise<LinkJudgment | null>[] = [];
  for (const candidate of pulls) {
    const pr = candidate.pull;
    const operations = changedOperations(candidate.diff);
    const changed = changedIdentifiers(candidate.diff);
    const elements = operations.flatMap((op) => {
      const diff = diffOperation(candidate.diff, op);
      return diff.status === 'diffed' ? diff.changes : [];
    });
    const pairs = versions.flatMap((decision) => {
      if (selectedVersions && !selectedVersions.has(decision.id)) return [];
      const key = threadKey(decision.channelId, decision.rootTs);
      const thread = extraction.observed.get(key);
      if (!thread) return [];
      const messages = thread.messages.filter((message) => decision.evidenceTs.includes(message.ts));
      if (messages.length !== new Set(decision.evidenceTs).size) return [];
      return [{ decision, key, thread, messages }];
    });
    // One pair per invocation keeps fixture keys and aliases stable across decision creation order.
    judgments.push(...pairs.map(async ({ decision, key, thread, messages }): Promise<LinkJudgment | null> => {
      run.check();
      const built = buildJudgeLinkInput({
        pr: { ...pr, changedElements: elements.map((element, i) => ({ ...element, ref: String(i) })) },
        decisions: [{
          decisionId: decision.decisionId, summary: decision.summary, messages,
          ...(deps.mode === 'live' ? { readingStatus: decision.aiStatus } : {}),
        }],
      }, { maxDecisions: deps.rules.llmOutput.judgeLinkMaxDecisions });
      const result = await deps.llm.call(built, { runId: run.snapshot.runId, signal: run.controller.signal });
      run.check();
      if (result.status === 'budget_paused') run.budgetPaused();
      const judged = result.status === 'ok' ? result.output.judgments[0] : undefined;
      const explicitReference = explicitReferenceSignal({ ...thread, decisionId: decision.decisionId, messageTs: thread.messages.map((m) => m.ts), pr: { ...pr, referencedThreads: candidate.referencedThreads } });
      if (!judged && !explicitReference) return null;
      const mentioned = extraction.identifiers.get(key) ?? [
        ...pathMentions(decision.summary), ...changed.filter((id) => containsIdentifier(decision.summary, id)),
      ];
      const score = linkConfidence({
        explicitReference,
        endpointOverlap: endpointOverlapSignal({ mentionedIdentifiers: mentioned, changedOperations: operations, changedIdentifiers: changed }),
        timing: timingSignal({ pr: { createdAt: pr.createdAt ?? pr.updatedAt, updatedAt: pr.updatedAt }, thread: { firstAt: slackTsToIso(thread.rootTs), lastAt: slackTsToIso(thread.messages.at(-1)!.ts) }, windowDays: deps.rules.link.timingWindowDays }),
        agreement: judged?.agreement ?? null,
      });
      const outcome: LinkJudgment['outcome'] | null = score.confidence === null
        ? (judged ? { kind: 'no_suggestion', agreement: judged.agreement } : null)
        : { kind: 'scored', confidence: score.confidence, signals: score.signals, rationale: judged?.rationale ?? 'The pull request explicitly references this decision.', agreement: judged?.agreement ?? null, signalsDisagree: score.signalsDisagree };
      if (!outcome) return null;
      return {
        channelId: thread.channelId, rootTs: thread.rootTs, prNumber: pr.number, prHeadSha: pr.headSha,
        decisionVersionId: decision.id, threadObservationNo: thread.observationNo, prObservationNo: candidate.observationNo, outcome,
      };
    }));
  }
  for (const judgment of await settleAll(judgments)) {
    if (judgment) publish(deps, run, { linkJudgments: [judgment] });
  }
}
