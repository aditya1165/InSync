import { applyDroppedExplanation, cardIdFor, limitedCardIdFor } from '../queries/cards.ts';
import { changedIdentifiers } from '../rules/contractDiff.ts';
import type { PrefilterPr } from '../rules/prefilter.ts';
import { prStateLabelRef } from '../rules/prLabels.ts';
import { classifySourceError } from '../sources/errors.ts';
import type { PullSummary } from '../sources/ports.ts';
import { pullKey, threadKey } from '../sources/cache.ts';
import { isoToSlackTs, slackTsToIso } from '../sources/slackTime.ts';
import type { PartialReason } from '#shared/enums.ts';
import { label } from '#shared/vocabulary.ts';
import { partialNotice } from '../queries/runNotices.ts';
import { scopedSources, settleAll, type PipelineDeps } from './context.ts';
import { observeThread } from '../sources/subjects.ts';
import { createDiscovery, hasRepliesAfterWindow, repliesInWindow } from './discovery.ts';
import { createEvidence } from './evidence.ts';
import { extractDiscussions, judgeDiscussions, readDiscussions, startDiscussionReads } from './discussions.ts';
import { draftImpact, loadComponent, loadPull, matchImpact } from './impact.ts';
import { createRunRegistry, type ActiveRun } from './runs.ts';

const rank = { high: 0, medium: 1, relevance_uncertain: 2, excluded: 3 };

export function createPipeline(deps: PipelineDeps) {
  const registry = createRunRegistry({ ...deps, retainMinutes: deps.limits.runs.retainFinishedMinutes });
  const discovery = createDiscovery(deps);
  const githubConfig = deps.sources.github;
  const identities = deps.roster.identities[deps.mode ?? 'fixture'] ?? {};
  const slackChannelCount = deps.sources.slack.channels.filter(({ whitelisted }) => whitelisted).length;

  async function tasks(personaId: string) {
    const identity = identities[personaId];
    if (!identity) return [];
    const { github } = scopedSources(deps, { window: null, trackedPrs: [], knownThreads: [], assigneeLogins: [identity.githubLogin] });
    const assigned = await github.listIssuesAssignedTo(identity.githubLogin);
    return assigned.filter((issue) => issue.state === 'open').sort((a, b) => a.number - b.number);
  }

  async function catchup(run: ActiveRun, taskId: number) {
    const { components } = deps.queries.getTaskContext(taskId);
    if (components.length === 0) {
      run.limitedContext = true;
      const id = limitedCardIdFor(taskId);
      run.cardIds.push(id);
      run.snapshot.cards = [...deps.queries.getCards(run.personaId, taskId, [id], deps.clock.now())];
    }
    run.stage('reading_sources');
    const { since, until } = run.snapshot.window;
    const tracked = deps.queries.getTrackedPrs(components.map(({ id }) => id));
    const known = deps.queries.getKnownRelevantPrs(taskId, deps.limits.links.knownRelevantPrCap);
    const knownThreads = deps.queries.getKnownDecisionThreads();
    const ports = scopedSources(deps, { window: { since, upperBound: until }, trackedPrs: tracked, knownThreads });
    const scoped = { ...deps, ...ports };
    const readGitHub = async () => {
      const listing = scoped.github.listPullsUpdatedSince(since).catch((error: unknown): readonly PullSummary[] => {
        if (classifySourceError(error) === null) throw error;
        run.reasons.add('github_unreachable');
        return [];
      });
      const needMappedFiles = tracked.length > 0 ? Promise.resolve(true) : listing.then((pulls) => pulls.length > 0);
      const [files, window] = await settleAll([
        needMappedFiles.then((needed) => needed ? settleAll(components.map((component) => loadComponent(scoped, run, component))) : []),
        listing.then(async (summaries) => {
          run.stage('reading_pr_diffs');
          const listed = new Map(summaries.map((summary) => [summary.number, summary]));
          const reads = await settleAll([...listed.values()].map((summary) => loadPull(scoped, run, summary.number, summary)));
          return { numbers: [...listed.keys()], pulls: reads.filter((pull) => pull !== null) };
        }),
      ]);
      return { numbers: window.numbers, componentFiles: files.filter((file) => file !== null), windowPulls: window.pulls };
    };
    const [github, discussions] = components.length === 0 ? [null, null] : await settleAll([
      readGitHub(),
      discovery.forRun(run, scoped.slack).then(async (found) => ({
        found,
        started: deps.mode === 'live' ? await startDiscussionReads(scoped, run, found, knownThreads) : undefined,
      })),
    ]);
    if (discussions && run.reasons.has('github_unreachable') && slackChannelCount > 0 && discussions.found.unreadable.length === slackChannelCount) {
      throw new Error('Catch-up source discovery failed.');
    }
    const { componentFiles, numbers, windowPulls } = github ?? { componentFiles: [], numbers: [], windowPulls: [] };
    const trackedRechecks = deps.queries.getAssessmentsToRecheck(new Map(componentFiles.map(({ component, inputSignature }) => [component.id, inputSignature])));
    const windowPrs = new Set(numbers);
    if (!github) run.stage('reading_pr_diffs');
    const trackedOnly = [...trackedRechecks.keys()].filter((number) => !windowPrs.has(number));
    const rechecked = await settleAll(trackedOnly.map((number) => loadPull(scoped, run, number)));
    const pulls = [...windowPulls, ...rechecked.filter((pull) => pull !== null)];
    run.stage('matching_component');
    const matches = pulls.flatMap((pull) => componentFiles.flatMap((component) => {
      if (!windowPrs.has(pull.pull.number) && !trackedRechecks.get(pull.pull.number)?.has(component.component.id)) return [];
      return matchImpact(pull, component) ?? [];
    }));
    matches.sort((a, b) => rank[a.relevance.label] - rank[b.relevance.label]);
    const candidates = [...new Set(matches.map((match) => match.pull))];
    const candidateNumbers = new Set(candidates.map(({ pull }) => pull.number));
    const knownPrs = known.filter((number) => !candidateNumbers.has(number));
    // Resolve allowlisted PR thread references before cards are projected for availability.
    const threads = discussions ? await readDiscussions(
      scoped, run, discussions.found, knownThreads, candidates.flatMap((candidate) => candidate.referencedThreads), discussions.started,
    ) : [];
    run.stage('drafting_impact');
    for (const match of matches) await draftImpact(deps, run, match);
    run.stage('checking_decisions');
    const knownIdentifiers = deps.queries.getKnownPrIdentifiers(taskId, knownPrs);
    const prefilterPrs: PrefilterPr[] = candidates.map((candidate) => ({
      ...candidate.pull, referencedThreads: candidate.referencedThreads, changedIdentifiers: changedIdentifiers(candidate.diff),
    }));
    if (threads.length > 0) for (const number of knownPrs) {
      run.check();
      const observation = deps.queries.getCurrentObservation({ kind: 'pr', id: String(number) });
      const cached = deps.cache.pulls.get(pullKey(number))?.pull;
      prefilterPrs.push({
        number, title: cached?.title ?? '', body: cached?.body ?? '',
        referencedThreads: observation?.referencedThreads ?? [], changedIdentifiers: knownIdentifiers.get(number) ?? [],
      });
    }
    const extracted = await extractDiscussions(deps, run, threads, {
      endpoints: components.flatMap((component) => component.endpoints),
      componentNames: components.map((component) => component.name),
      prs: prefilterPrs,
    });
    await judgeDiscussions(deps, run, candidates, extracted);
    const observedDecisions = new Set(deps.queries.getCurrentDecisionVersions()
      .filter(({ channelId, rootTs }) => extracted.observed.has(threadKey(channelId, rootTs))).map(({ id }) => id));
    const pending = deps.queries.getPairsToJudge(knownPrs, Number.MAX_SAFE_INTEGER)
      .filter(({ decisionVersionId }) => observedDecisions.has(decisionVersionId));
    const cap = deps.limits.links.judgingCapPerRun;
    const selected = pending.slice(0, cap);
    for (const number of new Set(selected.map(({ prNumber }) => prNumber))) {
      const pull = await loadPull(scoped, run, number);
      if (pull) await judgeDiscussions(deps, run, [pull], extracted, new Set(selected.filter((pair) => pair.prNumber === number).map((pair) => pair.decisionVersionId)));
    }
    run.check();
    run.snapshot.cards = deps.queries.getCards(run.personaId, taskId, run.cardIds, deps.clock.now())
      .map((card) => applyDroppedExplanation(card, run.droppedExplanations));
  }

  return {
    evidence: createEvidence(deps),
    tasks,
    async taskList(personaId: string) {
      const assigned = await tasks(personaId);
      const mappings = new Map(deps.queries.listMappings(personaId, deps.clock.now()).map((mapping) => [mapping.id, mapping]));
      return {
        tasks: assigned.map((issue) => {
          const cursor = deps.queries.getCursor(personaId, issue.number);
          const components = deps.queries.getTaskContext(issue.number).components;
          return {
            id: issue.number, title: issue.title, url: deps.urls.issue(issue.number),
            components: components.map((c) => ({ id: c.id, name: c.name, status: mappings.get(c.id)!.status })),
            windowStart: cursor?.windowStart ?? null, lastCatchupAt: cursor?.lastCatchupAt ?? null,
          };
        }),
        repo: { owner: githubConfig.owner, name: githubConfig.repo },
        epoch: deps.queries.getSettings().epoch,
      };
    },
    startCatchup: (personaId: string, taskId: number, since?: string) => registry.start(personaId, taskId, 'catchup', since, (run) => catchup(run, taskId)),
    retryAssessment(personaId: string, input: { prNumber: number; componentId: string; taskId: number; runId: string }) {
      const { prNumber, componentId, taskId, runId } = input;
      const saved = deps.queries.getCatchupView(personaId, taskId, deps.clock.now());
      const cardId = cardIdFor(prNumber, componentId);
      const component = deps.queries.getTaskContext(taskId).components.find(({ id }) => id === componentId);
      if (saved.runId !== runId || !saved.window || !saved.cards.some((card) => card.cardId === cardId) || !component) {
        return { ok: false, code: 'NOT_FOUND', message: 'Assessment not found in this catch-up.' } as const;
      }
      return registry.start(personaId, taskId, 'explain', undefined, async (run) => {
        const scoped = { ...deps, ...scopedSources(deps, { window: null, trackedPrs: [prNumber], knownThreads: [] }) };
        const pull = await loadPull(scoped, run, prNumber);
        if (!pull) return;
        run.stage('matching_component');
        const files = await loadComponent(scoped, run, component);
        const match = files && matchImpact(pull, files);
        if (!match) return;
        run.stage('drafting_impact');
        await draftImpact(deps, run, match);
        const [assessmentId] = run.assessmentIds;
        if (assessmentId !== undefined && !run.droppedExplanations.has(assessmentId)) run.explainPin = { catchupRunId: runId, cardId, assessmentId };
      }, undefined, saved.window);
    },
    startScan: (personaId: string, since?: string) => registry.start(personaId, null, 'scan', since, async (run) => {
      const window = run.snapshot.window;
      const knownThreads = deps.queries.getKnownDecisionThreads();
      const scoped = { ...deps, ...scopedSources(deps, { window: { since: window.since, upperBound: window.until }, trackedPrs: [], knownThreads }) };
      const found = await discovery.forRun(run, scoped.slack);
      const threads = await readDiscussions(scoped, run, found, knownThreads);
      if (slackChannelCount > 0 && found.unreadable.length === slackChannelCount) throw new Error('Discussion discovery failed.');
      run.stage('extracting_decisions');
      const result = await extractDiscussions(deps, run, threads);
      run.snapshot.scan = { threadsRead: threads.length, decisionsFound: result.found };
    }, discovery.scanSince(personaId)),
    snapshot: registry.snapshot,
    reset() {
      registry.reset();
      discovery.reset();
    },
    close: registry.close,
    async updates(since: string, until = deps.clock.now()) {
      const epoch = deps.queries.getSettings().epoch;
      const ports = scopedSources(deps, { window: { since, upperBound: until }, trackedPrs: [], knownThreads: [] });
      const reasons = new Set<PartialReason>();
      const githubFailure = (error: unknown) => {
        if (classifySourceError(error) === null) throw error;
        reasons.add('github_unreachable');
      };
      const [listed, discussion] = await Promise.all([
        ports.github.listPullsUpdatedSince(since).catch((error: unknown) => { githubFailure(error); return []; }),
        discovery.read(since, until, ports.slack),
      ]);
      if (discussion.capped) reasons.add('slack_history_too_long');
      if (discussion.unreadable.length) reasons.add('slack_unreachable');
      const prs = [];
      for (const summary of listed) {
        if (summary.updatedAt > until) continue;
        const pr = await ports.github.getPull(summary.number).catch((error: unknown) => { githubFailure(error); return null; });
        if (!pr || pr.updatedAt > until) continue;
        const author = deps.roster.personas.find((persona) => identities[persona.id]?.githubLogin === pr.authorLogin);
        prs.push({
          number: pr.number, title: pr.title, url: deps.urls.pullRequest(pr.number), state: pr.state,
          headSha: pr.headSha, baseRef: pr.baseRef, updatedAt: pr.updatedAt, authorName: author?.displayName ?? pr.authorLogin,
          stateLabel: prStateLabelRef({ prState: pr.state, baseRef: pr.baseRef, defaultBranch: githubConfig.defaultBranch }),
        });
      }
      const threads = [];
      const replyWindow = { since: isoToSlackTs(since), before: isoToSlackTs(until) };
      for (const thread of discussion.threads) {
        let { latestReply, replyCount } = thread;
        if (!thread.createdInWindow || hasRepliesAfterWindow(thread, until)) {
          const read = await observeThread(ports.slack, thread.channelId, thread.rootTs, { maxPages: deps.limits.slack.pageCapPerRun, replyWindow });
          if (read.kind !== 'observed') {
            if (read.kind === 'failed') reasons.add('slack_unreachable');
            continue;
          }
          if (!thread.createdInWindow && repliesInWindow(read.messages, since, until).length === 0) continue;
          const replies = read.messages.slice(1);
          latestReply = replies.at(-1)?.ts ?? null;
          replyCount = replies.length;
        }
        threads.push({
          channel: { id: thread.channelId, name: deps.sources.slack.channels.find((ch) => ch.id === thread.channelId)!.name },
          ref: { kind: 'slack_thread', channel: thread.channelId, rootTs: thread.rootTs },
          url: deps.urls.slackPermalink(thread.channelId, thread.rootTs),
          startedAt: slackTsToIso(thread.rootTs), latestReplyAt: latestReply ? slackTsToIso(latestReply) : null, replyCount,
        });
      }
      const problemReasons = [...reasons];
      const notice = partialNotice(problemReasons, null);
      const problems = notice.kind === 'partial' ? problemReasons.map((reason, i) => ({
        reason, label: reason === 'slack_history_too_long' ? label('updates.slack_history_capped') : notice.lines[i]!,
      })) : [];
      return { window: { since, until }, prs, epoch, threads, ...(problems.length ? { problems } : {}) };
    },
  };
}
export type Pipeline = ReturnType<typeof createPipeline>;
