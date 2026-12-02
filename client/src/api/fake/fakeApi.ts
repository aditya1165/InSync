// The typed fake API (plan §12, build step 1). It implements the same `Api` as the HTTP client and
// validates every request and response against the frozen route schemas in shared/routes.ts, so the
// client is built and tested against the contract until WP5 serves the real routes (tier 5.G).
//
// This is a stand-in for the server, not client logic: the small state rules here (what a review
// action changes, which actions an item offers next) exist only so screens can be exercised. The
// client never re-encodes them; it renders whatever `allowedActions` the API sends.
import type { z } from 'zod';
import type { ActionState } from '#shared/dto/common.ts';
import type { Card, ImpactCard } from '#shared/dto/cards.ts';
import type { DecisionDetail, DecisionListItem } from '#shared/dto/decisions.ts';
import type { EvidenceResponse } from '#shared/dto/evidence.ts';
import type { LinkItem } from '#shared/dto/links.ts';
import type { MappingItem } from '#shared/dto/mappings.ts';
import type { ReviewQueueItem } from '#shared/dto/queue.ts';
import type { CatchupView, RunNotice, RunSnapshot } from '#shared/dto/runs.ts';
import type { AppMode, EntityType, QueueTab, RunKind, Variant } from '#shared/enums.ts';
import { RESOLVING_ACTIONS, STAGES_BY_RUN_KIND } from '#shared/enums.ts';
import type { ErrorCode, ErrorCurrent } from '#shared/errors.ts';
import { ERROR_HTTP_STATUS } from '#shared/errors.ts';
import type { EvidenceRef } from '#shared/evidence.ts';
import { decodeEvidenceRef, encodeEvidenceRef } from '#shared/evidence.ts';
import { ROUTES } from '#shared/routes.ts';
import type { LabelRef } from '#shared/vocabulary.ts';
import { label } from '#shared/vocabulary.ts';
import type { Api, CallArgs, ResponseOf, RouteName } from '../types.ts';
import { ApiError } from '../types.ts';
import type { RunPlan } from './seed.ts';
import {
  CHANNEL_API,
  CHANNEL_UI,
  DAY,
  MESSAGES,
  NOW,
  PERSONAS,
  PRS,
  REMIND,
  REPO,
  UNAVAILABLE_REFS,
  act,
  evidenceFor,
  seedDecisions,
  seedLinks,
  seedMappings,
  seedPlans,
  seedTasks,
} from './seed.ts';

type Spec<R extends RouteName> = (typeof ROUTES)[R];
type Parsed<R extends RouteName, K extends 'params' | 'query' | 'body'> = Spec<R> extends { readonly [P in K]: infer S extends z.ZodType } ? z.output<S> : undefined;
export interface HandlerRequest<R extends RouteName> {
  readonly params: Parsed<R, 'params'>;
  readonly query: Parsed<R, 'query'>;
  readonly body: Parsed<R, 'body'>;
}
type Handlers = { [R in RouteName]: (request: HandlerRequest<R>) => ResponseOf<R> };
type Failure<R extends RouteName> = ApiError | ((request: HandlerRequest<R>, fake: FakeApi) => ApiError | undefined);

export interface FakeOptions {
  /** Required access code; any non-empty code works when unset. */
  readonly accessCode?: string;
  readonly adminCode?: string;
  /** Start with a session (skips the access code). */
  readonly signedIn?: boolean;
  /** Start with this persona chosen (implies signedIn). */
  readonly personaId?: string;
  readonly admin?: boolean;
  /** Simulated latency per call, in ms (0 in tests). */
  readonly latencyMs?: number;
  readonly studyPersonaId?: string | null;
}

interface FakeRun {
  readonly id: string;
  readonly kind: RunKind;
  readonly taskId: number | null;
  readonly plan: RunPlan;
  readonly since: string;
  readonly windowKind: 'automatic' | 'custom';
  readonly startedAt: string;
  polls: number;
}

interface Session {
  signedIn: boolean;
  personaId: string | null;
  admin: boolean;
  epoch: number;
}

type HistoryEvent = ResponseOf<'history'>['events'][number];

export interface FakeState {
  epoch: number;
  mode: AppMode;
  variant: Variant;
  studyPersonaId: string | null;
  session: Session;
  tasksByPersona: Map<string, number[]>;
  plans: Map<number, RunPlan>;
  views: Map<number, CatchupView>;
  runs: Map<string, FakeRun>;
  decisions: Map<string, DecisionDetail>;
  links: Map<number, LinkItem>;
  mappings: Map<string, MappingItem>;
  lastScan: { runId: string; finishedAt: string } | null;
  /** Decisions a scan adds when it finishes (for the before-any-scan state). */
  scanReveals: DecisionDetail[];
  scanNotices: RunNotice[];
  scanStatus: 'ready' | 'partial' | 'failed';
  /** Runs stop advancing after this many polls until it is cleared (tests step through snapshots). */
  pollLimit: number | null;
  unavailableRefs: Set<string>;
  deletedRefs: Set<string>;
  history: HistoryEvent[];
  undo: Map<string, unknown[]>;
  studyEvents: Array<{ event: string; subjectIds: string[] }>;
}

let uuidCounter = 0;
const nextUuid = () => `00000000-0000-4000-8000-${(++uuidCounter).toString(16).padStart(12, '0')}`;

function seedState(epoch: number, options: FakeOptions, session?: Session): FakeState {
  const links = seedLinks(epoch);
  const decisions = seedDecisions(epoch, links);
  const signedIn = options.signedIn === true || options.personaId !== undefined || options.admin === true;
  return {
    epoch,
    mode: 'fixture',
    variant: 'none',
    studyPersonaId: options.studyPersonaId ?? null,
    session: session ?? { signedIn, personaId: options.personaId ?? null, admin: options.admin ?? false, epoch },
    tasksByPersona: new Map([
      ['pat', [1, 2, 3]],
      ['riley', []],
      ['jordan', [3]],
    ]),
    plans: seedPlans(epoch, links),
    views: new Map(),
    runs: new Map(),
    decisions: new Map(decisions.map((d) => [d.id, d])),
    links: new Map(links.map((l) => [l.id, l])),
    mappings: new Map(seedMappings(epoch).map((m) => [m.id, m])),
    lastScan: { runId: nextUuid(), finishedAt: new Date(Date.parse(NOW) - 600_000).toISOString() },
    scanReveals: [],
    scanNotices: [],
    scanStatus: 'ready',
    pollLimit: null,
    unavailableRefs: new Set(UNAVAILABLE_REFS.map((r) => encodeEvidenceRef(r))),
    deletedRefs: new Set(),
    history: [],
    undo: new Map(),
    studyEvents: [],
  };
}

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

export function apiError(code: ErrorCode, current?: ErrorCurrent): ApiError {
  return new ApiError(code, ERROR_HTTP_STATUS[code], code.toLowerCase(), current);
}

export class FakeApi implements Api {
  state: FakeState;
  readonly calls: Array<{ route: RouteName; request: unknown }> = [];
  /** Requests that failed the route's request schema: a client bug. Tests assert this stays empty. */
  readonly violations: string[] = [];
  private readonly options: FakeOptions;
  private readonly failures = new Map<RouteName, Array<Failure<RouteName>>>();
  private readonly holds = new Map<RouteName, Promise<void>>();
  private readonly handlers: Handlers;
  private historyId = 100;

  constructor(options: FakeOptions = {}) {
    this.options = options;
    this.state = seedState(1, options);
    this.handlers = this.createHandlers();
  }

  // ── Test controls ───────────────────────────────────────────────────────────────────────────────
  /** The next call to `route` fails with this error (queued; one per call). */
  failNext<R extends RouteName>(route: R, failure: Failure<R>): void {
    const list = this.failures.get(route) ?? [];
    list.push(failure as Failure<RouteName>);
    this.failures.set(route, list);
  }

  /** Calls to `route` wait until the returned release function is called. */
  hold(route: RouteName): () => void {
    let release!: () => void;
    this.holds.set(route, new Promise<void>((resolve) => (release = resolve)));
    return () => {
      this.holds.delete(route);
      release();
    };
  }

  /** A server restart: in-memory runs are lost (design §5 restart; GET /api/runs/:id → 404). */
  restart(): void {
    this.state.runs.clear();
  }

  callsTo(route: RouteName): unknown[] {
    return this.calls.filter((c) => c.route === route).map((c) => c.request);
  }

  setEvidenceUnavailable(ref: EvidenceRef, unavailable = true): void {
    const key = encodeEvidenceRef(ref);
    if (unavailable) this.state.unavailableRefs.add(key);
    else this.state.unavailableRefs.delete(key);
  }

  // ── Api ─────────────────────────────────────────────────────────────────────────────────────────
  async call<R extends RouteName>(route: R, ...args: CallArgs<R>): Promise<ResponseOf<R>> {
    const spec = ROUTES[route] as Spec<RouteName>;
    const raw = (args[0] ?? {}) as { params?: unknown; query?: unknown; body?: unknown };
    this.calls.push({ route, request: clone(raw) });
    if (this.options.latencyMs) await new Promise((r) => setTimeout(r, this.options.latencyMs));
    const hold = this.holds.get(route);
    if (hold) await hold;

    const parsed = { params: undefined as unknown, query: undefined as unknown, body: undefined as unknown };
    for (const part of ['params', 'query', 'body'] as const) {
      const schema = (spec as Partial<Record<typeof part, z.ZodType>>)[part];
      if (!schema) continue;
      const result = schema.safeParse(raw[part] ?? (part === 'query' ? {} : undefined));
      if (!result.success) {
        this.violations.push(`${route}.${part}: ${result.error.message}`);
        throw apiError('VALIDATION');
      }
      parsed[part] = result.data;
    }
    const request = parsed as HandlerRequest<R>;

    this.checkGuard(spec);
    const failure = this.failures.get(route)?.shift() as Failure<R> | undefined;
    if (failure) {
      const error = failure instanceof ApiError ? failure : failure(request, this);
      if (error) throw error;
    }
    if (spec.mutation && spec.guard === 'persona') this.checkEpoch(request.body);

    const result = (this.handlers[route] as (r: HandlerRequest<R>) => ResponseOf<R>)(request);
    const schema = spec.response.schema;
    if (schema === 'csv' || schema === 'empty') return result;
    const out = (schema as z.ZodType).safeParse(clone(result));
    if (!out.success) throw new Error(`fake ${route} produced an invalid response: ${out.error.message}`);
    return out.data as ResponseOf<R>;
  }

  private checkGuard(spec: Spec<RouteName>): void {
    const s = this.state.session;
    if (spec.guard === 'public') return;
    if (!s.signedIn) throw apiError('UNAUTHENTICATED');
    if (spec.guard === 'persona' && !s.personaId) throw apiError('FORBIDDEN');
    if (spec.guard === 'admin' && !s.admin) throw apiError('FORBIDDEN');
  }

  /** A stale epoch, in the session or the echoed body, is refused with RESET (INV-17, §14.13). */
  private checkEpoch(body: unknown): void {
    const echoed = (body as { epoch?: unknown } | undefined)?.epoch;
    if (this.state.session.epoch !== this.state.epoch) throw apiError('RESET');
    if (typeof echoed === 'number' && echoed !== this.state.epoch) throw apiError('RESET');
  }

  // ── Helpers used by handlers and tests ──────────────────────────────────────────────────────────
  get persona() {
    const id = this.state.session.personaId;
    return PERSONAS.find((p) => p.id === id) ?? null;
  }

  private me(): ResponseOf<'me'> {
    const s = this.state.session;
    return {
      persona: this.persona,
      admin: s.admin,
      epoch: this.state.epoch,
      mode: this.state.mode,
      studyLocked: this.state.studyPersonaId !== null && s.personaId === this.state.studyPersonaId,
    };
  }

  private adminState(): ResponseOf<'adminState'> {
    return {
      mode: this.state.mode,
      variant: this.state.variant,
      epoch: this.state.epoch,
      studyPersonaId: this.state.studyPersonaId,
      availableModes: ['fixture'],
      spend: { day: NOW.slice(0, 10), settledUsd: 0.12, reservedUsd: 0, capUsd: 2 },
      warnings: [],
    };
  }

  allCards(): Card[] {
    return [...this.state.plans.values()].flatMap((p) => p.cards);
  }

  findImpact(itemId: number): ImpactCard | undefined {
    return this.allCards().find((c): c is ImpactCard => c.kind === 'impact' && c.review.itemId === itemId);
  }

  private replaceCard(card: Card): void {
    for (const plan of this.state.plans.values()) {
      plan.cards = plan.cards.map((c) => (c.cardId === card.cardId ? card : c));
    }
    for (const view of this.state.views.values()) {
      view.cards = view.cards.map((c) => (c.cardId === card.cardId ? card : c));
    }
  }

  private replaceLink(link: LinkItem): void {
    this.state.links.set(link.id, link);
    for (const [id, d] of this.state.decisions) {
      if (d.links.some((l) => l.id === link.id)) this.state.decisions.set(id, { ...d, links: d.links.map((l) => (l.id === link.id ? link : l)) });
    }
  }

  private pushUndo(key: string, previous: unknown): void {
    this.state.undo.set(key, [...(this.state.undo.get(key) ?? []), clone(previous)]);
  }

  private record(entityType: EntityType, entityId: string, action: string, undoesEventId: number | null = null): void {
    const p = this.persona;
    this.state.history.unshift({
      id: ++this.historyId,
      at: NOW,
      actor: p ? { personaId: p.id, displayName: p.displayName } : null,
      entityType,
      entityId,
      action,
      undoesEventId,
    });
  }

  private requireVersion(current: { version: number }, expected: number, item: unknown): void {
    if (current.version !== expected) {
      throw apiError('CONFLICT', {
        version: current.version,
        changedBy: { personaId: 'riley', displayName: 'Riley' },
        changedAt: NOW,
        item,
      });
    }
  }

  /** The impact actions offered for a review state, keeping the card's evidence rule (fake server). */
  private impactActions(card: ImpactCard, state: ImpactCard['review']['state']): ActionState[] {
    if (state !== 'needs_review') return act('reopen', 'undo');
    const available = card.evidenceState === 'available' || card.evidenceState === 'changed';
    if (available) return [...act('confirm', 'not_relevant'), REMIND, ...act('dismiss')];
    return [
      ...(['confirm', 'not_relevant'] as const).map((a) => ({ action: a, enabled: false, reason: 'evidence_unavailable' as const, options: null })),
      REMIND,
      { action: 'dismiss', enabled: false, reason: 'evidence_unavailable', options: null },
      ...act('retry_evidence'),
    ];
  }

  private snapshot(run: FakeRun): RunSnapshot {
    const stages = STAGES_BY_RUN_KIND[run.kind];
    const final = run.polls >= stages.length;
    const failed = final && run.plan.status === 'failed';
    const revealed = run.kind === 'scan' ? 0 : Math.max(0, Math.min(run.plan.cards.length, run.polls - (run.kind === 'explain' ? 1 : 3)));
    const arrived = new Set(run.plan.arrival.slice(0, final ? run.plan.arrival.length : revealed));
    const drafting = !final && run.polls < stages.length - 1;
    const cards = failed
      ? []
      : run.plan.cards
          .filter((c) => arrived.has(c.cardId))
          .map((c) => (c.kind === 'impact' && drafting ? { ...c, impact: { ...c.impact, explanation: { state: 'drafting' as const, text: null } } } : c));
    return {
      runId: run.id,
      kind: run.kind,
      taskId: run.taskId,
      status: final ? run.plan.status : 'running',
      stages: stages.map((name, i) => ({
        name,
        label: label(`stage.${name}`),
        status: final ? (failed && i === stages.length - 2 ? 'failed' : failed && i === stages.length - 1 ? 'pending' : 'done') : i < run.polls - 1 ? 'done' : i === run.polls - 1 ? 'running' : 'pending',
      })),
      cards,
      notices: final ? run.plan.notices : [],
      window: { since: run.since, until: NOW, kind: run.windowKind },
      coverage: this.coverage(run.since, run.plan.knownThreads),
      scan: run.kind === 'scan' && final ? { threadsRead: 6, decisionsFound: this.state.decisions.size } : null,
      startedAt: run.startedAt,
      finishedAt: final ? NOW : null,
      epoch: this.state.epoch,
    };
  }

  private coverage(since: string, known: RunPlan['knownThreads']): RunSnapshot['coverage'] {
    const date = fmtDate(since);
    const labels: LabelRef[] = [label('catchup.slack_coverage', { date })];
    if (known && known.refreshed < known.total) labels.push(label('catchup.known_threads', known));
    return { slackThreadsSince: since, knownThreads: known, labels };
  }

  private startRun(kind: RunKind, taskId: number | null, plan: RunPlan, since?: string): string {
    const id = nextUuid();
    this.state.runs.set(id, {
      id,
      kind,
      taskId,
      plan,
      since: since ?? new Date(Date.parse(NOW) - 3 * DAY).toISOString(),
      windowKind: since ? 'custom' : 'automatic',
      startedAt: NOW,
      polls: 0,
    });
    return id;
  }

  private finishRun(run: FakeRun, snap: RunSnapshot): void {
    if (run.kind === 'catchup' && run.taskId !== null) {
      this.state.views.set(run.taskId, {
        taskId: run.taskId,
        runId: run.id,
        status: snap.status,
        cards: snap.cards,
        notices: snap.notices,
        window: snap.window,
        coverage: snap.coverage,
        updatedAt: NOW,
        epoch: this.state.epoch,
      });
    }
    if (run.kind === 'scan') {
      for (const d of this.state.scanReveals) this.state.decisions.set(d.id, d);
      this.state.scanReveals = [];
      if (snap.status !== 'failed') this.state.lastScan = { runId: run.id, finishedAt: NOW };
    }
    if (run.kind === 'explain') {
      for (const card of snap.cards) this.replaceCard(card);
    }
  }

  private queueItems(): ReviewQueueItem[] {
    const items: ReviewQueueItem[] = [];
    for (const card of this.allCards()) {
      if (card.kind !== 'impact') continue;
      const tab: QueueTab = card.review.state === 'snoozed' ? 'remind_later' : card.review.state;
      const unavailable = card.evidenceState === 'unavailable';
      const uncertain = unavailable || card.impact.certainty === 'impact_uncertain' || card.relevance.label === 'relevance_uncertain';
      items.push({
        type: 'impact',
        tab,
        uncertain,
        header: {
          typeLabel: label('queue.type.impact'),
          title: `#${card.pr.number} ${card.pr.title}`,
          prChip: card.pr.stateLabel,
          uncertainty: unavailable ? label('uncertainty.evidence_unavailable') : card.impact.certainty === 'impact_uncertain' ? label('uncertainty.impact_uncertain') : null,
        },
        destination: { screen: 'catchup', taskId: card.taskId, cardId: card.cardId },
        item: card,
      });
    }
    for (const link of this.state.links.values()) {
      const open = link.state === 'suggested' || link.flags.length > 0;
      items.push({
        type: 'link',
        tab: open ? 'needs_review' : 'resolved',
        uncertain: link.state === 'suggested',
        header: {
          typeLabel: label('queue.type.link'),
          title: `${link.decision.id} · #${link.pr.number} ${link.pr.title}`,
          prChip: link.pr.stateLabel,
          uncertainty: link.state === 'suggested' ? label('uncertainty.possible_match') : null,
        },
        destination: { screen: 'decisions', decisionId: link.decision.id },
        item: link,
      });
    }
    for (const d of this.state.decisions.values()) {
      const open = d.status.flags.length > 0 || d.status.sm === 'candidate';
      items.push({
        type: 'decision',
        tab: open ? 'needs_review' : 'resolved',
        uncertain: d.status.flags.length > 0,
        header: { typeLabel: label('queue.type.decision'), title: `${d.id} · ${d.title}`, prChip: null, uncertainty: null },
        destination: { screen: 'decisions', decisionId: d.id },
        item: toListItem(d),
      });
    }
    return items.sort((a, b) => Number(b.uncertain) - Number(a.uncertain));
  }

  private requireDecision(id: string): DecisionDetail {
    const d = this.state.decisions.get(id);
    if (!d) throw apiError('NOT_FOUND');
    return d;
  }

  // ── Route handlers ──────────────────────────────────────────────────────────────────────────────
  private createHandlers(): Handlers {
    const s = () => this.state;
    return {
      login: ({ body }) => {
        const required = this.options.accessCode;
        if (required !== undefined && body.accessCode !== required) throw apiError('UNAUTHENTICATED');
        s().session = { signedIn: true, personaId: null, admin: false, epoch: s().epoch };
        return this.me();
      },
      personas: () => ({ personas: PERSONAS, lockedPersonaId: s().studyPersonaId }),
      selectPersona: ({ body }) => {
        if (!PERSONAS.some((p) => p.id === body.personaId)) throw apiError('VALIDATION');
        if (s().studyPersonaId && body.personaId !== s().studyPersonaId) throw apiError('FORBIDDEN');
        s().session = { ...s().session, personaId: body.personaId, epoch: s().epoch };
        return this.me();
      },
      me: () => this.me(),
      logout: () => {
        s().session = { signedIn: false, personaId: null, admin: false, epoch: s().epoch };
      },

      tasks: () => {
        const ids = s().tasksByPersona.get(s().session.personaId ?? '') ?? [];
        return { tasks: seedTasks().filter((t) => ids.includes(t.id)), repo: REPO, epoch: s().epoch };
      },
      startCatchup: ({ body }) => {
        const plan = s().plans.get(body.taskId);
        if (!plan) throw apiError('NOT_FOUND');
        return { runId: this.startRun('catchup', body.taskId, plan, body.since) };
      },
      latestCatchup: ({ query }) => {
        const view = s().views.get(query.taskId);
        if (view) return { ...view, epoch: s().epoch };
        const running = [...s().runs.values()].find((r) => r.kind === 'catchup' && r.taskId === query.taskId && r.polls < STAGES_BY_RUN_KIND.catchup.length);
        return {
          taskId: query.taskId,
          runId: running?.id ?? null,
          status: running ? 'running' : null,
          cards: [],
          notices: [],
          window: null,
          coverage: null,
          updatedAt: null,
          epoch: s().epoch,
        };
      },
      startScan: ({ body }) => {
        const plan: RunPlan = { cards: [], status: s().scanStatus, notices: s().scanNotices, arrival: [], knownThreads: null };
        return { runId: this.startRun('scan', null, plan, body.since) };
      },
      run: ({ params }) => {
        const run = s().runs.get(params.id);
        if (!run) throw apiError('NOT_FOUND');
        const wasFinal = run.polls >= STAGES_BY_RUN_KIND[run.kind].length;
        if (s().pollLimit === null || run.polls < (s().pollLimit ?? 0)) run.polls += 1;
        const snap = this.snapshot(run);
        if (!wasFinal && snap.status !== 'running') this.finishRun(run, snap);
        return snap;
      },
      updates: ({ query }) => ({
        window: { since: query.since, until: query.until ?? NOW },
        prs: Object.values(PRS),
        threads: Object.values(MESSAGES).map((m) => ({
          channel: m.channel,
          ref: { kind: 'slack_thread' as const, channel: m.channel.id, rootTs: m.rootTs },
          url: `https://sample.slack.com/archives/${m.channel.id}/p${m.rootTs.replace('.', '')}`,
          startedAt: new Date(Number(m.rootTs.split('.')[0]) * 1000).toISOString(),
          latestReplyAt: null,
          replyCount: Math.max(0, m.messages.length - 1),
        })),
        epoch: s().epoch,
      }),
      assessment: ({ params }) => {
        const card = this.allCards().find((c): c is ImpactCard => c.kind === 'impact' && c.impact.assessmentId === params.id);
        if (!card) throw apiError('NOT_FOUND');
        return { assessmentId: card.impact.assessmentId, pr: card.pr, component: card.component, endpoint: card.endpoint, impact: card.impact };
      },
      retryAssessment: ({ body }) => {
        const card = this.allCards().find((c): c is ImpactCard => c.kind === 'impact' && c.pr.number === body.prNumber && c.component.id === body.componentId);
        if (!card) throw apiError('NOT_FOUND');
        const ready: ImpactCard = { ...card, impact: { ...card.impact, explanation: { state: 'ready', text: card.impact.explanation.text ?? 'The PR changes a field the component reads.' } } };
        const plan: RunPlan = { cards: [ready], status: 'ready', notices: [], arrival: [ready.cardId], knownThreads: null };
        return { runId: this.startRun('explain', body.taskId, plan) };
      },

      evidence: ({ params }) => {
        const ref = decodeEvidenceRef(params.ref);
        if (!ref) throw apiError('VALIDATION');
        return evidenceFor(ref, s().unavailableRefs, s().deletedRefs) satisfies EvidenceResponse;
      },
      retryEvidence: ({ body }) => {
        const { type, id } = body.itemRef;
        const refresh = <T extends { evidenceState: string; allowedActions: ActionState[] }>(item: T): T => ({
          ...item,
          evidenceState: 'available',
          allowedActions: item.allowedActions.filter((a) => a.action !== 'retry_evidence').map((a) => (a.enabled ? a : { ...a, enabled: true, reason: null })),
        });
        let item: unknown;
        if (type === 'impact') {
          const card = this.findImpact(Number(id));
          if (!card) throw apiError('NOT_FOUND');
          for (const r of [{ kind: 'pr' as const, number: card.pr.number }]) this.setEvidenceUnavailable(r, false);
          const next = refresh(card);
          this.replaceCard(next);
          item = next;
        } else if (type === 'link') {
          const link = s().links.get(Number(id));
          if (!link) throw apiError('NOT_FOUND');
          this.setEvidenceUnavailable({ kind: 'pr', number: link.pr.number }, false);
          item = refresh(link);
          this.replaceLink(item as LinkItem);
        } else if (type === 'decision') {
          const d = this.requireDecision(id);
          item = refresh(d);
          s().decisions.set(id, item as DecisionDetail);
        } else {
          const m = s().mappings.get(id);
          if (!m) throw apiError('NOT_FOUND');
          item = refresh(m);
          s().mappings.set(id, item as MappingItem);
        }
        return { evidenceState: 'available', item, epoch: s().epoch };
      },

      decisions: () => ({
        decisions: [...s().decisions.values()].map(toListItem),
        channels: [CHANNEL_API, CHANNEL_UI],
        lastScan: s().lastScan,
        epoch: s().epoch,
      }),
      decision: ({ params }) => ({ ...this.requireDecision(params.id), epoch: s().epoch }),
      setDecisionStatus: ({ params, body }) => {
        const d = this.requireDecision(params.id);
        this.requireVersion(d, body.expectedVersion, d);
        if (!d.setStatus || d.setStatus.versionId !== body.versionId || d.setStatus.observationId !== body.observationId) {
          throw apiError('CHANGED', { version: d.version, changedBy: null, changedAt: null, item: d });
        }
        this.pushUndo(`decision:${d.id}`, d);
        const me = this.persona!;
        const date = fmtDate(NOW);
        const chip: Record<typeof body.status, LabelRef> = {
          confirmed: label('status.confirmed_by', { name: me.displayName, date }),
          unresolved: label('status.marked_unresolved_by', { name: me.displayName, date }),
          not_a_decision: label('status.marked_not_a_decision_by', { name: me.displayName, date }),
          superseded: label('status.marked_superseded_by', { decision: body.supersededBy ?? '', name: me.displayName, date }),
        };
        const heading: Record<typeof body.status, LabelRef> = {
          confirmed: label('reading.confirmed'),
          unresolved: label('reading.marked_unresolved_by', { name: me.displayName, date }),
          not_a_decision: label('reading.marked_not_a_decision_by', { name: me.displayName, date }),
          superseded: label('reading.marked_superseded_by', { decision: body.supersededBy ?? '', name: me.displayName, date }),
        };
        const next: DecisionDetail = {
          ...d,
          readings: {
            earlier: null,
            current: {
              ...d.readings.current,
              heading: heading[body.status],
              byline: body.status === 'confirmed' ? label('reading.confirmed_by', { name: me.displayName, date }) : null,
              humanStatus: body.status,
              attribution: { by: { personaId: me.id, displayName: me.displayName }, at: NOW },
              supersededBy: body.supersededBy ?? null,
            },
            notice: null,
          },
          thread: { ...d.thread, messages: d.thread.messages.map((m) => ({ ...m, tags: [], changedSinceAnalysis: false })) },
          setStatus: { ...d.setStatus, heading: label('set_status.heading'), supersededBy: body.supersededBy ?? null },
          status: { sm: body.status, aiStatus: d.status.aiStatus, flags: [], chips: [chip[body.status]] },
          version: d.version + 1,
          allowedActions: [
            { action: 'set_status', enabled: true, reason: null, options: ['confirmed', 'unresolved', 'not_a_decision', 'superseded'] },
            ...act('undo'),
          ],
        };
        s().decisions.set(d.id, next);
        this.record('decision', d.id, `set_status:${body.status}`);
        return next;
      },
      links: () => ({ links: [...s().links.values()], epoch: s().epoch }),
      reviewLink: ({ params, body }) => {
        const link = s().links.get(params.id);
        if (!link) throw apiError('NOT_FOUND');
        this.requireVersion(link, body.expectedVersion, link);
        const b = link.binding;
        if (b.decisionVersionId !== body.decisionVersionId || b.threadObservationId !== body.threadObservationId || b.prObservationId !== body.prObservationId) {
          throw apiError('CHANGED', { version: link.version, changedBy: null, changedAt: null, item: link });
        }
        this.pushUndo(`pr_link:${link.id}`, link);
        const me = this.persona!;
        const next: LinkItem = {
          ...link,
          state: body.action === 'confirm' ? 'confirmed' : 'rejected',
          headline: [],
          chips: body.action === 'reject' ? [label('link.rejected_by', { name: me.displayName, date: fmtDate(NOW) })] : [],
          flags: [],
          decided: { by: { personaId: me.id, displayName: me.displayName }, at: NOW },
          version: link.version + 1,
          allowedActions: act('confirm_link', 'reject_link', 'undo').filter((a) => a.action !== (body.action === 'confirm' ? 'confirm_link' : 'reject_link')),
        };
        this.replaceLink(next);
        this.record('pr_link', String(link.id), body.action);
        return next;
      },
      createLink: ({ body }) => {
        const d = this.requireDecision(body.decisionId);
        const id = Math.max(...s().links.keys()) + 1;
        const p = Object.values(PRS).find((x) => x.number === body.prNumber) ?? PRS.rename;
        const next: LinkItem = {
          ...(s().links.values().next().value as LinkItem),
          id,
          decision: { id: d.id, title: d.title },
          pr: p,
          state: 'confirmed',
          origin: 'user',
          confidence: null,
          signals: [],
          headline: [],
          chips: [],
          flags: [],
          version: 1,
          allowedActions: act('undo'),
          epoch: s().epoch,
        };
        this.replaceLink(next);
        return next;
      },

      reviewQueue: ({ query }) => {
        const all = this.queueItems();
        const zero = () => ({ all: 0, impact: 0, link: 0, decision: 0 });
        const counts = { needs_review: zero(), remind_later: zero(), resolved: zero() };
        for (const item of all) {
          counts[item.tab].all += 1;
          counts[item.tab][item.type] += 1;
        }
        const items = all.filter((i) => i.tab === query.tab && (query.type === 'all' || i.type === query.type));
        return { counts, items, epoch: s().epoch };
      },
      reviewItemAction: ({ params, body }) => {
        const card = this.findImpact(params.id);
        if (!card) throw apiError('NOT_FOUND');
        if (card.impact.assessmentId !== body.assessmentId) throw apiError('CHANGED', { version: card.review.version, changedBy: null, changedAt: null, item: card });
        this.requireVersion(card.review, body.expectedVersion, card);
        if (RESOLVING_ACTIONS.includes(body.action as never) && card.evidenceState !== 'available' && card.evidenceState !== 'changed') {
          throw apiError('EVIDENCE_UNAVAILABLE');
        }
        this.pushUndo(`review_item:${card.review.itemId}`, card);
        const state = body.action === 'reopen' ? 'needs_review' : body.action === 'remind_later' ? 'snoozed' : 'resolved';
        const outcome = body.action === 'confirm' ? 'confirmed' : body.action === 'not_relevant' ? 'not_relevant' : body.action === 'dismiss' ? 'dismissed' : null;
        const snoozeUntil = body.action === 'remind_later' ? (body.remindPreset === 'in_1_hour' ? new Date(Date.parse(NOW) + 3_600_000).toISOString() : '2026-11-30T17:00:00.000Z') : null;
        const next: ImpactCard = {
          ...card,
          review: { ...card.review, state, outcome, snoozeUntil, updatedSinceReview: false, version: card.review.version + 1 },
          flags: card.flags.filter((f) => f.flag !== 'updated_since_review'),
          allowedActions: this.impactActions(card, state),
        };
        this.replaceCard(next);
        this.record('review_item', String(card.review.itemId), body.action);
        return next;
      },
      history: ({ query }) => ({
        events: s().history.filter((e) => (query.entityType ? e.entityType === query.entityType && e.entityId === query.entityId : e.actor?.personaId === s().session.personaId)),
        epoch: s().epoch,
      }),
      undo: ({ params, body }) => {
        const key = `${params.type}:${params.id}`;
        const stack = s().undo.get(key) ?? [];
        const previous = stack.pop();
        if (!previous) throw apiError('CONFLICT', { version: body.expectedVersion, changedBy: null, changedAt: null, item: null });
        const last = s().history.find((e) => e.entityType === params.type && e.entityId === params.id && e.undoesEventId === null);
        let item: unknown;
        if (params.type === 'review_item') {
          const current = this.findImpact(Number(params.id))!;
          const prev = previous as ImpactCard;
          item = { ...prev, review: { ...prev.review, version: current.review.version + 1 } };
          this.replaceCard(item as ImpactCard);
        } else if (params.type === 'pr_link') {
          const current = s().links.get(Number(params.id))!;
          item = { ...(previous as LinkItem), version: current.version + 1 };
          this.replaceLink(item as LinkItem);
        } else if (params.type === 'decision') {
          const current = this.requireDecision(params.id);
          item = { ...(previous as DecisionDetail), version: current.version + 1 };
          s().decisions.set(params.id, item as DecisionDetail);
        } else {
          const current = s().mappings.get(params.id);
          item = { ...(previous as MappingItem), version: (current?.version ?? 0) + 1 };
          s().mappings.set(params.id, item as MappingItem);
        }
        this.record(params.type, params.id, 'undo', last?.id ?? null);
        return { undoneEventId: last?.id ?? 1, entityType: params.type, entityId: params.id, item };
      },

      mappings: () => ({ mappings: [...s().mappings.values()], epoch: s().epoch }),
      createMapping: ({ body }) => {
        const id = `cmp-${body.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`.slice(0, 64);
        const item: MappingItem = {
          id,
          name: body.name,
          status: 'not_verified',
          statusLabel: label('mapping.not_verified'),
          outdatedReason: null,
          verified: null,
          paths: body.paths,
          endpoints: body.endpoints,
          taskIds: body.taskIds,
          mappingVersion: 1,
          version: 1,
          allowedActions: act('edit_mapping', 'verify_mapping', 'remove_mapping'),
          evidenceState: 'available',
          epoch: s().epoch,
        };
        s().mappings.set(id, item);
        this.record('component', id, 'create');
        return item;
      },
      updateMapping: ({ params, body }) => {
        const m = s().mappings.get(params.id);
        if (!m) throw apiError('NOT_FOUND');
        this.requireVersion(m, body.expectedVersion, m);
        this.pushUndo(`component:${m.id}`, m);
        const item: MappingItem = {
          ...m,
          name: body.name,
          paths: body.paths,
          endpoints: body.endpoints,
          taskIds: body.taskIds,
          status: 'not_verified',
          statusLabel: label('mapping.not_verified'),
          outdatedReason: null,
          verified: null,
          mappingVersion: m.mappingVersion + 1,
          version: m.version + 1,
          allowedActions: act('edit_mapping', 'verify_mapping', 'remove_mapping', 'undo'),
        };
        s().mappings.set(m.id, item);
        this.record('component', m.id, 'edit');
        return item;
      },
      verifyMapping: ({ params, body }) => {
        const m = s().mappings.get(params.id);
        if (!m) throw apiError('NOT_FOUND');
        this.requireVersion(m, body.expectedVersion, m);
        this.pushUndo(`component:${m.id}`, m);
        const me = this.persona!;
        const verified = body.action === 'verify';
        const item: MappingItem = {
          ...m,
          status: verified ? 'verified' : 'not_verified',
          statusLabel: label(verified ? 'mapping.verified' : 'mapping.not_verified'),
          verified: verified ? { by: { personaId: me.id, displayName: me.displayName }, at: NOW } : null,
          version: m.version + 1,
          allowedActions: act('edit_mapping', verified ? 'unverify_mapping' : 'verify_mapping', 'remove_mapping', 'undo'),
        };
        s().mappings.set(m.id, item);
        this.record('component', m.id, body.action);
        return item;
      },
      removeMapping: ({ params, body }) => {
        const m = s().mappings.get(params.id);
        if (!m) throw apiError('NOT_FOUND');
        this.requireVersion(m, body.expectedVersion, m);
        this.pushUndo(`component:${m.id}`, m);
        const item: MappingItem = { ...m, status: 'removed', statusLabel: label('mapping.removed'), version: m.version + 1, allowedActions: act('undo') };
        s().mappings.set(m.id, item);
        this.record('component', m.id, 'remove');
        return item;
      },

      adminLogin: ({ body }) => {
        const required = this.options.adminCode;
        if (required !== undefined && body.adminCode !== required) throw apiError('UNAUTHENTICATED');
        s().session = { ...s().session, admin: true };
        return this.adminState();
      },
      adminState: () => this.adminState(),
      adminReset: ({ body }) => {
        const session = { ...s().session };
        this.state = seedState(s().epoch + 1, this.options, session);
        this.state.mode = body.mode;
        this.state.variant = body.variant;
        this.state.studyPersonaId = body.studyPersonaId;
        return this.adminState();
      },
      adminMetrics: () => ({ runs: [] }),
      studyLog: () => 'event,subject\n',
      studyEvent: ({ body }) => {
        s().studyEvents.push({ event: body.event, subjectIds: body.subjectIds });
      },
      health: () => ({ ok: true, db: 'ok', mode: s().mode, warnings: [] }),
    };
  }
}

export function toListItem(d: DecisionDetail): DecisionListItem {
  return {
    id: d.id,
    title: d.title,
    channel: d.channel,
    rootTs: d.rootTs,
    threadUrl: d.threadUrl,
    status: d.status,
    linkedPrs: d.links.map((l) => ({ linkId: l.id, number: l.pr.number, chips: l.chips })),
    version: d.version,
    allowedActions: d.allowedActions,
    evidenceState: d.evidenceState,
    epoch: d.epoch,
  };
}

function fmtDate(iso: string): string {
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(iso));
}

export function createFakeApi(options: FakeOptions = {}): FakeApi {
  return new FakeApi(options);
}

/** Every resolving action of an item, disabled with a reason (for tests building unavailable items). */
export function disableResolving(actions: ActionState[], reason: 'evidence_unavailable' | 'checking_evidence'): ActionState[] {
  return actions.map((a) => ((RESOLVING_ACTIONS as readonly string[]).includes(a.action) ? { ...a, enabled: false, reason } : a));
}
