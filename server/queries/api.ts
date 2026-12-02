// Read-only projections (design §3 `queries/`, R2-4, R2-9). Persona- and epoch-scoped (R2-11); queries
// may use rules/ (SM tables, availability; X-4) and never sources, llm or commands. http reads item DTOs
// here; the pipeline reads its run inputs here. WP4 implements; WP0 fixes the signatures.
import { partialNotice } from './runNotices.ts';
import type { Clock } from '#shared/clock.ts';
import type { AiStatus, AppMode, EntityType, HttpMethod, PrState, QueueItemType, QueueTab, SubjectKind, Variant } from '#shared/enums.ts';
import { ENTITY_TYPES } from '#shared/enums.ts';
import type { HistoryEvent } from '#shared/dto/history.ts';
import type { AdminState, adminMetricsSchema } from '#shared/dto/admin.ts';
import type { z } from 'zod';
import type { Card } from '#shared/dto/cards.ts';
import type { ImpactCard } from '#shared/dto/cards.ts';
import type { ItemRef } from '#shared/dto/evidence.ts';
import { encodeEvidenceRef, type EvidenceRef } from '#shared/evidence.ts';
import type { DecisionDetail, DecisionListItem, decisionsResponseSchema } from '#shared/dto/decisions.ts';
import type { LinkItem } from '#shared/dto/links.ts';
import type { MappingItem } from '#shared/dto/mappings.ts';
import type { ReviewQueueItem } from '#shared/dto/queue.ts';
import type { CatchupView } from '#shared/dto/runs.ts';
import type { RunNotice } from '#shared/dto/runs.ts';
import { label } from '#shared/vocabulary.ts';
import type { Store } from '../store/db.ts';
import { deriveDecision, deriveLink, deriveMapping, mappingSmState, type DeriveContext } from '../store/itemState.ts';
import { createReadRepo, subjectIds, SYSTEM } from '../store/repos/read.ts';
import { applyDroppedExplanation, parseCardId } from './cards.ts';
import { cardFor, decisionDetail, decisionListItem, impactTask, limitedCard, linkItem, mappingItem, person, reviewQueue, whitelistedChannels, type View } from './present.ts';
import { citedSubjects, componentSubject, prSubject, threadSubject, type SubjectKey } from '../rules/subjects.ts';
import { RULES } from './rules.ts';

export interface AppSettings {
  readonly mode: AppMode;
  readonly variant: Variant;
  readonly epoch: number;
  readonly studyPersonaId: string | null;
}

export interface TaskComponent {
  readonly id: string;
  readonly name: string;
  readonly mappingVersion: number;
  readonly paths: readonly string[];
  readonly endpoints: ReadonlyArray<{ readonly method: HttpMethod; readonly pathTemplate: string; readonly responseIdentifiers: readonly string[] }>;
  /** verified_version = mapping_version and not outdated (R2-16, K-2). */
  readonly verified: boolean;
  readonly outdated: boolean;
}

export interface TaskContext {
  readonly taskId: number;
  readonly components: readonly TaskComponent[];
  /** Digest of the task's component set (stands in for a task version, OV-7, K-7). */
  readonly componentSetDigest: string;
}

export interface CursorState {
  readonly windowStart: string | null;
  readonly lastCatchupAt: string | null;
  readonly lastRunId: string | null;
}

export interface ObservationRow {
  readonly id: number;
  readonly subjectKind: SubjectKind;
  readonly subjectId: string;
  readonly observationNo: number;
  readonly fingerprint: string;
  readonly messageDigests: Readonly<Record<string, string>> | null;
  readonly prState: PrState | null;
  readonly baseRef: string | null;
  readonly referencedThreads: ReadonlyArray<{ readonly channelId: string; readonly rootTs: string }> | null;
  readonly observedAt: string;
  readonly lastCheckedAt: string | null;
  readonly lastFailedAt: string | null;
  readonly deletedAt: string | null;
}

export interface KnownThread {
  readonly decisionId: string;
  readonly channelId: string;
  readonly rootTs: string;
  /** Rotation key: the later of last_checked_at and last_failed_at (OV5-11). */
  readonly lastAttemptAt: string | null;
}

export interface ReadyAssessment {
  readonly id: number;
  readonly promptVersion: string;
  readonly model: string;
  readonly hasExplanation: boolean;
}

export interface DecisionVersionRow {
  readonly id: number;
  readonly decisionId: string;
  readonly versionNo: number;
  readonly channelId: string;
  readonly rootTs: string;
  readonly summary: string;
  readonly evidenceTs: readonly string[];
  readonly aiStatus: AiStatus;
  readonly promptVersion: string;
  readonly confirmedObservationNo: number | null;
}

export interface PairToJudge {
  readonly decisionVersionId: number;
  readonly decisionId: string;
  readonly prNumber: number;
  /** null: never judged on this version (judged first, K3). */
  readonly judgedAt: string | null;
}

export interface Queries {
  getSettings(): AppSettings;
  getAdminState(): AdminState;
  getAdminMetrics(): z.infer<typeof adminMetricsSchema>;
  listStudyEvents(): ReturnType<ReturnType<typeof createReadRepo>['listStudyEvents']>;
  getTaskComponents(taskIds: readonly number[]): ReadonlyMap<number, readonly { id: string; name: string }[]>;
  getTaskContext(taskId: number): TaskContext;
  getCursor(personaId: string, taskId: number): CursorState | null;
  getCurrentObservation(subject: { kind: SubjectKind; id: string }): ObservationRow | null;
  getEvidenceTarget(personaId: string, ref: EvidenceRef): { subject: SubjectKey; digest?: string; paths?: readonly string[] } | null;
  getEvidenceItem(personaId: string, ref: ItemRef, now: string): { item: ImpactCard | LinkItem | DecisionDetail | MappingItem; subjects: SubjectKey[] } | null;
  getComponentPaths(componentId: string): readonly string[];
  getKnownDecisionThreads(): readonly KnownThread[];
  /** PRs with a stored assessment or link, re-read outside the window (UD-24, UD-26). */
  getTrackedPrs(componentIds: readonly string[]): readonly number[];
  getAssessmentsToRecheck(inputSignatures: ReadonlyMap<string, string>): ReadonlyMap<number, ReadonlySet<string>>;
  getKnownRelevantPrs(taskId: number, cap: number): readonly number[];
  getKnownPrIdentifiers(taskId: number, prNumbers: readonly number[]): ReadonlyMap<number, readonly string[]>;
  /** Only a `ready` assessment is reused (OV5-13). */
  getReadyAssessment(prNumber: number, componentId: string, factKey: string): ReadyAssessment | null;
  getCurrentDecisionVersions(): readonly DecisionVersionRow[];
  /** Known-PR rotation: never-judged pairs first, then the oldest judged_at (K3, OV5-6). */
  getPairsToJudge(prNumbers: readonly number[], cap: number): readonly PairToJudge[];
  getSpendToday(): { readonly settledUsd: number; readonly reservedUsd: number };

  // Item DTO projections for http; `now` drives lazy snoozes and TTL expiry (design §9 item 7).
  getCards(personaId: string, taskId: number, cardIds: readonly string[], now: string): readonly Card[];
  getImpactByReviewId(personaId: string, id: number, now: string): ImpactCard | null;
  getImpactByAssessmentId(personaId: string, id: number, now: string): ImpactCard | null;
  getCatchupView(personaId: string, taskId: number, now: string): CatchupView;
  listDecisions(personaId: string, now: string): readonly DecisionListItem[];
  getDecisionsPage(personaId: string, now: string): z.infer<typeof decisionsResponseSchema>;
  getDecisionDetail(personaId: string, decisionId: string, now: string): DecisionDetail | null;
  listLinks(personaId: string, now: string): readonly LinkItem[];
  getLink(personaId: string, id: number, now: string): LinkItem | null;
  getMapping(personaId: string, id: string, now: string): MappingItem | null;
  getReviewQueue(
    personaId: string,
    filter: { tab: QueueTab; type: QueueItemType | 'all' },
    now: string,
  ): { counts: Record<QueueTab, Record<'all' | QueueItemType, number>>; items: readonly ReviewQueueItem[] };
  listMappings(personaId: string, now: string): readonly MappingItem[];
  /**
   * CCR-4, GET /api/history: an entity's events (a personal review item only for its owner), or with
   * `entity` null the persona's own actions (Review history). Undo targets human events only (D10).
   */
  getHistory(personaId: string, entity: { entityType: EntityType; entityId: string } | null): readonly HistoryEvent[];
}

export function createQueries(store: Store, clock: Clock): Queries {
  // queries/ gets only the read repository (R2-4); nothing here writes.
  const read = createReadRepo(store.db);
  const env = store.env;
  const ttlMinutes = env.limits.evidence.ttlMinutes;
  const derive = (now: string): DeriveContext => ({ read, rules: RULES, now, ttlMinutes });
  const view = (personaId: string, now: string): View => ({ read, env, derive: derive(now), epoch: read.getSettings().epoch, viewer: personaId });

  function taskComponents(taskId: number): TaskComponent[] {
    return read.getTaskComponentIds(taskId).map((id) => {
      const c = read.getComponent(id)!;
      const sm = mappingSmState(c);
      return {
        id: c.id,
        name: c.name,
        mappingVersion: c.mappingVersion,
        paths: read.getPaths(c.id),
        endpoints: read.getEndpoints(c.id).map((e) => ({ method: e.method, pathTemplate: e.pathTemplate, responseIdentifiers: [...e.responseIdentifiers] })),
        verified: sm === 'verified',
        outdated: sm === 'outdated',
      };
    });
  }

  function impactByReviewId(personaId: string, id: number, now: string, assessmentId?: number) {
    const row = read.getReviewItem(id);
    if (!row || row.personaId !== personaId) return null;
    const v = view(personaId, now);
    const taskId = impactTask(v, row);
    return taskId === null ? null : cardFor(v, taskId, row.prNumber, row.componentId, assessmentId);
  }

  function getLink(personaId: string, id: number, now: string) {
    const row = read.getLink(id);
    if (!row) return null;
    const v = view(personaId, now);
    const state = deriveLink(v.derive, row);
    return state ? linkItem(v, state) : null;
  }

  function getMapping(personaId: string, id: string, now: string) {
    const row = read.getComponent(id);
    if (!row) return null;
    const v = view(personaId, now);
    return mappingItem(v, deriveMapping(v.derive, row));
  }

  return {
    getSettings: () => read.getSettings(),

    getAdminState() {
      const s = read.getSettings();
      const day = clock.now().slice(0, 10);
      const spent = read.spendForDay(day);
      return {
        mode: s.mode,
        variant: s.variant,
        epoch: s.epoch,
        studyPersonaId: s.studyPersonaId,
        availableModes: env.availableModes ?? ['fixture'],
        spend: { day, settledUsd: spent.settledUsd, reservedUsd: spent.reservedUsd, capUsd: env.limits.spend.dailyCapUsd },
        warnings: [],
      };
    },

    getAdminMetrics() {
      return { runs: read.listRunMetrics(read.getSettings().epoch).map((run) => ({
        runId: run.id, kind: run.kind, personaId: run.personaId, taskId: run.taskId, status: run.status,
        startedAt: run.startedAt, finishedAt: run.finishedAt, stageTimingsMs: { ...run.stageTimingsMs }, llmCalls: run.llmCalls, costUsd: run.costUsd,
      })) };
    },

    listStudyEvents: () => read.listStudyEvents(),

    getTaskComponents: (taskIds) => new Map(taskIds.map((t) => [t, read.getTaskComponentIds(t).map((id) => ({ id, name: read.getComponent(id)!.name }))])),

    getTaskContext: (taskId) => ({ taskId, components: taskComponents(taskId), componentSetDigest: read.componentSetDigest(taskId) }),

    getCursor(personaId, taskId) {
      const s = read.getCatchupState(personaId, taskId);
      return s ? { windowStart: s.windowStart, lastCatchupAt: s.lastCatchupAt, lastRunId: s.lastRunId } : null;
    },

    getCurrentObservation: (subject) => read.getCurrentObservation(subject.kind, subject.id),

    getComponentPaths: (id) => read.getPaths(id),
    getImpactByReviewId: impactByReviewId,
    getImpactByAssessmentId(personaId, id, now) {
      const assessment = read.getAssessment(id);
      if (!assessment) return null;
      const row = read.getReviewItemByKey(personaId, assessment.prNumber, assessment.componentId);
      if (!row) return null;
      const visible = row.currentAssessmentId === id || row.reviewedAssessmentId === id
        || read.listCatchupStates(personaId).some((state) => state.lastView?.pinnedAssessmentIds.includes(id));
      return visible ? impactByReviewId(personaId, row.id, now, id) : null;
    },
    getLink,
    getMapping,

    getEvidenceTarget(personaId, ref) {
      if (ref.kind === 'slack_msg' || ref.kind === 'slack_thread') {
        const decisions = read.listDecisions().filter((decision) => decision.channelId === ref.channel);
        if (ref.kind === 'slack_thread') {
          const shared = decisions.some(({ rootTs }) => rootTs === ref.rootTs);
          const impact = read.listReviewItems(personaId).some(({ prNumber }) =>
            read.getCurrentObservation('pr', String(prNumber))?.referencedThreads?.some((thread) => thread.channelId === ref.channel && thread.rootTs === ref.rootTs));
          return shared || impact ? { subject: threadSubject(ref.channel, ref.rootTs) } : null;
        }
        for (const decision of decisions) {
          const cited = read.listVersions(decision.id).reverse().flatMap((version) => version.evidence).find(({ ts }) => ts === ref.ts);
          if (cited) return { subject: threadSubject(ref.channel, decision.rootTs), digest: cited.digest };
          const subject = threadSubject(ref.channel, decision.rootTs);
          if (read.getCurrentObservation(subject.kind, subject.id)?.messageDigests?.[ref.ts]) return { subject };
        }
        return null;
      }
      const reviews = read.listReviewItems(personaId);
      if (ref.kind === 'pr') {
        const shared = read.listLinksForPr(ref.number).some(({ state }) => state !== 'not_suggested');
        return shared || reviews.some(({ prNumber }) => prNumber === ref.number) ? { subject: prSubject(ref.number) } : null;
      }
      const key = encodeEvidenceRef(ref);
      const pinned = new Set(read.listCatchupStates(personaId).flatMap((state) => state.lastView?.pinnedAssessmentIds ?? []));
      for (const review of reviews) {
        for (const a of read.listAssessmentsForPair(review.prNumber, review.componentId)) {
          if (a.id !== review.currentAssessmentId && a.id !== review.reviewedAssessmentId && !pinned.has(a.id)) continue;
          const citation = a.citations.find((item) => encodeEvidenceRef(item.ref) === key);
          const matched = citation || [...a.changedElements, ...a.uncertainReads].some((item) => encodeEvidenceRef(item.ref) === key);
          if (!matched) continue;
          return ref.kind === 'file_lines'
            ? { subject: componentSubject(a.componentId), paths: read.getPaths(a.componentId), ...(citation ? { digest: citation.digest } : {}) }
            : { subject: prSubject(a.prNumber) };
        }
      }
      return null;
    },

    getEvidenceItem(personaId, { type, id }, now) {
      if (type === 'impact') {
        const item = impactByReviewId(personaId, Number(id), now);
        if (!item) return null;
        const referencedThreads = read.getCurrentObservation('pr', String(item.pr.number))?.referencedThreads ?? [];
        return { item, subjects: citedSubjects({ type, prNumber: item.pr.number, componentId: item.component.id, referencedThreads }) };
      }
      if (type === 'mapping') {
        const item = getMapping(personaId, id, now);
        return item ? { item, subjects: [componentSubject(id)] } : null;
      }
      const item = type === 'link' ? getLink(personaId, Number(id), now) : null;
      if (type === 'link' && !item) return null;
      const row = read.getDecision(item?.decision.id ?? id);
      if (!row) return null;
      const { channelId, rootTs } = row;
      return item ? { item, subjects: citedSubjects({ type: 'link', channelId, rootTs, prNumber: item.pr.number }) }
        : { item: decisionDetail(view(personaId, now), deriveDecision(derive(now), row)), subjects: citedSubjects({ type: 'decision', channelId, rootTs }) };
    },

    getKnownDecisionThreads() {
      const later = (a: string | null, b: string | null) => (a === null ? b : b === null ? a : a > b ? a : b);
      return read
        .listDecisions()
        .map((d) => {
          const o = read.getCurrentObservation('slack_thread', subjectIds.thread(d.channelId, d.rootTs));
          return { decisionId: d.id, channelId: d.channelId, rootTs: d.rootTs, lastAttemptAt: o ? later(o.lastCheckedAt, o.lastFailedAt) : null };
        })
        .sort((a, b) => (a.lastAttemptAt ?? '') .localeCompare(b.lastAttemptAt ?? ''));
    },

    getTrackedPrs(componentIds) {
      const ids = new Set(componentIds);
      const prs = new Set<number>([
        ...read.listAssessments().filter((a) => ids.has(a.componentId)).map((a) => a.prNumber),
        ...read.listLinks().map((l) => l.prNumber),
      ]);
      return [...prs].sort((a, b) => a - b);
    },

    getAssessmentsToRecheck(inputSignatures) {
      const latestByPair = new Set<string>();
      const rechecks = new Map<number, Set<string>>();
      for (const a of read.listAssessments().sort((a, b) => b.id - a.id)) {
        const signature = inputSignatures.get(a.componentId);
        if (signature === undefined || a.status === 'outdated') continue;
        const pair = JSON.stringify([a.prNumber, a.componentId]);
        if (latestByPair.has(pair)) continue;
        latestByPair.add(pair);
        if (a.inputSignature === signature) continue;
        const components = rechecks.get(a.prNumber) ?? new Set<string>();
        components.add(a.componentId);
        rechecks.set(a.prNumber, components);
      }
      return rechecks;
    },

    getKnownRelevantPrs(taskId, cap) {
      const ids = new Set(read.getTaskComponentIds(taskId));
      const prs: number[] = [];
      const relevant = read
        .listAssessments()
        .filter((a) => ids.has(a.componentId) && a.status === 'ready' && a.relevance.label !== 'excluded')
        .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : b.id - a.id));
      for (const a of relevant) if (!prs.includes(a.prNumber)) prs.push(a.prNumber);
      return prs.slice(0, cap);
    },

    getKnownPrIdentifiers(taskId, prNumbers) {
      const components = new Set(read.getTaskComponentIds(taskId));
      const prs = new Set(prNumbers);
      const identifiers = new Map<number, Set<string>>();
      for (const a of read.listAssessments()) {
        if (!prs.has(a.prNumber) || !components.has(a.componentId) || a.status !== 'ready') continue;
        const fields = identifiers.get(a.prNumber) ?? new Set<string>();
        for (const element of a.changedElements) {
          if (element.old) fields.add(element.old);
          if (element.new) fields.add(element.new);
        }
        identifiers.set(a.prNumber, fields);
      }
      return new Map([...identifiers].map(([number, fields]) => [number, [...fields]]));
    },

    getReadyAssessment(prNumber, componentId, factKey) {
      const a = read.getAssessmentByKey(prNumber, componentId, factKey);
      return a && a.status === 'ready' ? { id: a.id, promptVersion: a.promptVersion ?? '', model: a.model ?? '', hasExplanation: a.explanation !== null } : null;
    },

    getCurrentDecisionVersions() {
      return read.listDecisions().map((d) => {
        const v = read.getVersion(d.currentVersionId!)!;
        const confirmedObservationNo = d.humanStatus === 'confirmed' && d.humanVersionId === v.id
          ? read.getObservation(v.sourceObservationId)?.observationNo ?? null
          : null;
        return {
          id: v.id, decisionId: d.id, versionNo: v.versionNo, channelId: d.channelId, rootTs: d.rootTs,
          summary: v.summary, evidenceTs: v.evidence.map((e) => e.ts), aiStatus: v.aiStatus,
          promptVersion: v.promptVersion, confirmedObservationNo,
        };
      });
    },

    getPairsToJudge(prNumbers, cap) {
      const pairs: Array<PairToJudge & { seq: number }> = [];
      for (const d of read.listDecisions()) {
        const current = d.currentVersionId!;
        for (const prNumber of prNumbers) {
          const l = read.getLinkByPair(d.id, prNumber);
          // "Judged on X": decision_version_id = X while undecided, ai_decision_version_id = X once decided.
          const judgedOnCurrent = l?.judgedAt != null && (l.state === 'suggested' || l.state === 'not_suggested' ? l.decisionVersionId === current : l.aiDecisionVersionId === current);
          if (!judgedOnCurrent) pairs.push({ decisionVersionId: current, decisionId: d.id, prNumber, judgedAt: l?.judgedAt ?? null, seq: d.seq });
        }
      }
      // Never-judged pairs first, then the oldest judged_at (K3, OV5-6).
      return pairs
        .sort((a, b) => (a.judgedAt === null ? 0 : 1) - (b.judgedAt === null ? 0 : 1) || (a.judgedAt ?? '').localeCompare(b.judgedAt ?? '') || a.seq - b.seq || a.prNumber - b.prNumber)
        .slice(0, cap)
        .map(({ seq: _seq, ...p }) => p);
    },

    getSpendToday: () => read.spendForDay(clock.now().slice(0, 10)),

    getCards(personaId, taskId, cardIds, now) {
      const v = view(personaId, now);
      const cards: Card[] = [];
      for (const id of cardIds) {
        const parsed = parseCardId(id);
        if (parsed?.kind === 'limited' && parsed.taskId === taskId) cards.push(limitedCard(v, taskId));
        if (parsed?.kind === 'impact') {
          const card = cardFor(v, taskId, parsed.prNumber, parsed.componentId);
          if (card) cards.push(card);
        }
      }
      return cards;
    },

    getCatchupView(personaId, taskId, now) {
      const v = view(personaId, now);
      const state = read.getCatchupState(personaId, taskId);
      const saved = state?.lastView ?? null;
      const latest = read.latestCatchup(personaId, taskId, v.epoch);
      if (latest?.status === 'running') return {
        taskId, runId: latest.id, status: latest.status, cards: [], notices: [],
        window: { since: latest.since, until: latest.upperBound, kind: latest.windowKind }, coverage: null, updatedAt: null, epoch: v.epoch,
      };
      if (!state || !saved) return { taskId, runId: null, status: null, cards: [], notices: [], window: null, coverage: null, updatedAt: null, epoch: v.epoch };
      const cards: Card[] = [];
      const dropped = new Set(saved.droppedExplanations);
      saved.cardIds.forEach((id, i) => {
        const parsed = parseCardId(id);
        if (parsed?.kind === 'limited') cards.push(limitedCard(v, taskId));
        if (parsed?.kind === 'impact') {
          const card = cardFor(v, taskId, parsed.prNumber, parsed.componentId, saved.pinnedAssessmentIds[i]);
          if (card) cards.push(applyDroppedExplanation(card, dropped));
        }
      });
      // The reasons finishRun saved with the view (CCR-2), each once, above the "nothing is skipped" line.
      const notices: RunNotice[] =
        saved.status === 'partial' && saved.partialReasons.length > 0
          ? [partialNotice(saved.partialReasons, saved.window.kind === 'custom' ? saved.window.since : state.windowStart)]
          : [];
      if (cards.some((card) => card.kind === 'impact' && card.impact.uncertainReasons.includes('budget_paused'))) {
        notices.push({ kind: 'budget_paused', label: label('budget.paused') });
      }
      const k = saved.coverage.knownThreads;
      const labels = [
        ...(saved.coverage.slackThreadsSince ? [label('catchup.slack_coverage', { date: saved.coverage.slackThreadsSince.slice(0, 10) })] : []),
        ...(k && k.refreshed < k.total ? [label('catchup.known_threads', { refreshed: k.refreshed, total: k.total })] : []),
      ];
      return {
        taskId,
        runId: saved.runId,
        status: saved.status,
        cards,
        notices,
        window: saved.window,
        coverage: { slackThreadsSince: saved.coverage.slackThreadsSince, knownThreads: saved.coverage.knownThreads, labels },
        updatedAt: saved.updatedAt,
        epoch: v.epoch,
      };
    },

    listDecisions(personaId, now) {
      const v = view(personaId, now);
      return read.listDecisions().map((d) => decisionListItem(v, deriveDecision(v.derive, d)));
    },

    getDecisionsPage(personaId, now) {
      const v = view(personaId, now);
      const scan = read.lastScan(v.epoch);
      return {
        decisions: read.listDecisions().map((d) => decisionListItem(v, deriveDecision(v.derive, d))),
        channels: whitelistedChannels(v),
        lastScan: scan?.finishedAt ? { runId: scan.id, finishedAt: scan.finishedAt } : null,
        epoch: v.epoch,
      };
    },

    getDecisionDetail(personaId, decisionId, now) {
      const v = view(personaId, now);
      const d = read.getDecision(decisionId);
      return d ? decisionDetail(v, deriveDecision(v.derive, d)) : null;
    },

    listLinks(personaId, now) {
      const v = view(personaId, now);
      return read
        .listLinks()
        .map((l) => deriveLink(v.derive, l))
        .filter((l) => l !== null)
        .map((l) => linkItem(v, l));
    },

    getReviewQueue: (personaId, filter, now) => reviewQueue(view(personaId, now), filter),

    getHistory(personaId, entity) {
      const v = view(personaId, clock.now());
      const known = new Set<string>(ENTITY_TYPES);
      // A review item is personal (FR-RV-10): only its owner reads its events.
      if (entity?.entityType === 'review_item' && read.getReviewItem(Number(entity.entityId))?.personaId !== personaId) return [];
      const rows = entity
        ? read.listAudit({ entityType: entity.entityType, entityId: entity.entityId })
        : read.listAudit({ actor: personaId }).filter((e) => known.has(e.entityType));
      return rows.map((e) => ({
        id: e.id,
        at: e.at,
        actor: e.actor === SYSTEM ? null : person(v, e.actor),
        entityType: e.entityType as EntityType,
        entityId: e.entityId,
        action: e.action,
        undoesEventId: e.undoesEventId,
      }));
    },

    listMappings(personaId, now) {
      const v = view(personaId, now);
      return read.listComponents().map((c) => mappingItem(v, deriveMapping(v.derive, c)));
    },
  };
}
