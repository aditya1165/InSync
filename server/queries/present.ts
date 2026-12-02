// Item DTO projections (design §8, §13; C10, C9, OVC2): every DTO carries allowedActions, evidenceState
// and epoch from store/itemState, the same derivation commands use (INV-26). Labels are vocabulary
// LabelRefs only (INV-15). Data the store doesn't keep (PR titles, message authors, URLs) comes from the
// display port (store/env.ts).
//
// Read-time classification, the PR-state label and the link headline come from rules/ (WP2).
import type { ImpactCard, LimitedTaskContextCard } from '#shared/dto/cards.ts';
import type { DecisionDetail, DecisionListItem, DecisionStatusView } from '#shared/dto/decisions.ts';
import type { LinkItem } from '#shared/dto/links.ts';
import type { MappingItem } from '#shared/dto/mappings.ts';
import type { PrSummary } from '#shared/dto/prs.ts';
import type { ReviewQueueItem } from '#shared/dto/queue.ts';
import type { CardLinkSignal, LinkConfidence, PrState, QueueItemType, QueueTab } from '#shared/enums.ts';
import { label, type LabelRef } from '#shared/vocabulary.ts';
import { changeLabel as ruleChangeLabel } from '../rules/contractDiff.ts';
import { classificationChip, classify as classifyImpact } from '../rules/classification.ts';
import { linkHeadline as headlineFor } from '../rules/headline.ts';
import { prStateLabel, prStateLabelRef } from '../rules/prLabels.ts';
import type { StoreEnv } from '../store/env.ts';
import {
  deriveDecision,
  deriveImpact,
  deriveLink,
  deriveMapping,
  type DecisionState,
  type DeriveContext,
  type ImpactState,
  type LinkDerived,
  type MappingState,
} from '../store/itemState.ts';
import { subjectIds, type ReadRepo } from '../store/repos/read.ts';
import type { AssessmentRow, ReviewItemRow, VersionRow } from '../store/rows.ts';
import { cardIdFor, limitedCardIdFor } from './cards.ts';

const ZERO_SHA = '0'.repeat(40);
const CONFIDENCE_RANK: Record<LinkConfidence, number> = { high: 0, medium: 1, low: 2 };

export interface View {
  readonly read: ReadRepo;
  readonly env: StoreEnv;
  readonly derive: DeriveContext;
  readonly epoch: number;
  readonly viewer: string;
}

// ── Small helpers ─────────────────────────────────────────────────────────────────────────────────
const dateOf = (iso: string) => iso.slice(0, 10);

function modeBlocks(v: View) {
  const mode = v.read.getSettings().mode;
  return {
    sources: v.env.sources[mode] ?? v.env.sources.fixture,
    identities: v.env.roster.identities[mode] ?? v.env.roster.identities.fixture,
  };
}

export function person(v: View, personaId: string) {
  return { personaId, displayName: v.env.roster.personas.find((p) => p.id === personaId)?.displayName ?? personaId };
}

const nameOf = (v: View, personaId: string) => person(v, personaId).displayName;

function personaBySlackUser(v: View, slackUserId: string): string | null {
  return Object.entries(modeBlocks(v).identities).find(([, id]) => id.slackUserId === slackUserId)?.[0] ?? null;
}

function channelRef(v: View, channelId: string) {
  return { id: channelId, name: modeBlocks(v).sources.slack.channels.find((c) => c.id === channelId)?.name ?? channelId };
}

export function whitelistedChannels(v: View) {
  return modeBlocks(v).sources.slack.channels.filter((c) => c.whitelisted).map((c) => ({ id: c.id, name: c.name }));
}

// ── PRs: summary, state label, classification (design §6) ───────────────────────────────────────
function prFacts(v: View, prNumber: number) {
  const observation = v.read.getCurrentObservation('pr', subjectIds.pr(prNumber));
  const defaultBranch = modeBlocks(v).sources.github.defaultBranch;
  return { state: (observation?.prState ?? 'open') as PrState, baseRef: observation?.baseRef ?? defaultBranch, defaultBranch, observation };
}

export function prSummary(v: View, prNumber: number, knownHead: string | null = null): PrSummary {
  const facts = prFacts(v, prNumber);
  const display = v.env.display.pr(prNumber);
  const login = display?.authorLogin ?? null;
  const author = login === null ? null : (Object.entries(modeBlocks(v).identities).find(([, id]) => id.githubLogin === login)?.[0] ?? null);
  return {
    number: prNumber,
    title: display?.title ?? `#${prNumber}`,
    url: v.env.display.prUrl(prNumber),
    state: facts.state,
    headSha: v.read.latestHeadSha(prNumber) ?? knownHead ?? display?.headSha ?? ZERO_SHA,
    baseRef: facts.baseRef,
    updatedAt: display?.updatedAt ?? facts.observation?.observedAt ?? v.derive.now,
    authorName: author !== null ? nameOf(v, author) : (login ?? ''),
    stateLabel: prStateLabelRef({ prState: facts.state, baseRef: facts.baseRef, defaultBranch: facts.defaultBranch }),
  };
}

/** Read-time classification and chip from WP2's rules (design §6, DR4-6): one implementation for cards and links. */
function classify(v: View, a: AssessmentRow) {
  const facts = prFacts(v, a.prNumber);
  const prLabel = prStateLabel({ prState: facts.state, baseRef: facts.baseRef, defaultBranch: facts.defaultBranch });
  const classified = classifyImpact({ changedElements: a.changedElements, citationCount: a.citations.length, uncertainReasons: a.uncertainReasons }, prLabel);
  return { ...classified, chip: classificationChip(classified, prLabel) };
}

// ── Decisions (SM-1; DR3-1, DR3-6, W4, X6, X9) ───────────────────────────────────────────────────
function humanChip(v: View, s: DecisionState): LabelRef {
  const d = s.decision;
  if (d.humanStatus === null) return label(`ai.${s.current.aiStatus}`);
  const params = { name: nameOf(v, d.humanBy!), date: dateOf(d.humanAt!) };
  switch (d.humanStatus) {
    case 'confirmed':
      return label('status.confirmed_by', params);
    case 'unresolved':
      return label('status.marked_unresolved_by', params);
    case 'not_a_decision':
      return label('status.marked_not_a_decision_by', params);
    case 'superseded':
      return label('status.marked_superseded_by', { ...params, decision: d.supersededBy! });
  }
}

export function statusView(v: View, s: DecisionState): DecisionStatusView {
  const flagChips = s.flags.map((f) => label(`status.${f}`));
  return { sm: s.sm, aiStatus: s.current.aiStatus, flags: s.flags, chips: [humanChip(v, s), ...flagChips] };
}

function visibleLinks(v: View, decisionId: string, s: DecisionState): LinkDerived[] {
  return v.read
    .listLinksForDecision(decisionId)
    .map((l) => deriveLink(v.derive, l, s))
    .filter((l): l is LinkDerived => l !== null);
}

export function decisionListItem(v: View, s: DecisionState): DecisionListItem {
  const d = s.decision;
  return {
    id: d.id,
    title: s.current.summary,
    channel: channelRef(v, d.channelId),
    rootTs: d.rootTs,
    threadUrl: v.env.display.slackThreadUrl(d.channelId, d.rootTs),
    status: statusView(v, s),
    linkedPrs: visibleLinks(v, d.id, s).map((l) => ({ linkId: l.link.id, number: l.link.prNumber, chips: linkChips(v, l) })),
    version: d.version,
    allowedActions: s.allowedActions(v.viewer),
    evidenceState: s.evidenceState,
    epoch: v.epoch,
  };
}

function reading(v: View, s: DecisionState, version: VersionRow, bound: boolean): DecisionDetail['readings']['current'] {
  const d = s.decision;
  const human = bound && d.humanStatus !== null ? d.humanStatus : null;
  const params = human ? { name: nameOf(v, d.humanBy!), date: dateOf(d.humanAt!) } : null;
  let heading: LabelRef = label('reading.new_ai');
  let byline: LabelRef | null = null;
  if (human && params) {
    if (human === 'confirmed') {
      heading = label('reading.confirmed');
      byline = label('reading.confirmed_by', params);
    } else if (human === 'unresolved') heading = label('reading.marked_unresolved_by', params);
    else if (human === 'not_a_decision') heading = label('reading.marked_not_a_decision_by', params);
    else heading = label('reading.marked_superseded_by', { ...params, decision: d.supersededBy! });
  }
  return {
    versionId: version.id,
    heading,
    byline,
    summary: version.summary,
    aiStatus: version.aiStatus,
    aiLabel: label(`ai.${version.aiStatus}`),
    humanStatus: human,
    attribution: human ? { by: person(v, d.humanBy!), at: d.humanAt! } : null,
    supersededBy: human === 'superseded' ? d.supersededBy : null,
  };
}

export function decisionDetail(v: View, s: DecisionState): DecisionDetail {
  const d = s.decision;
  const observed = s.observation?.messageDigests ?? {};
  const deletedThread = s.observation?.deletedAt != null;
  const authors = v.env.display.threadAuthors(d.channelId, d.rootTs) ?? {};
  const viewerSlackId = modeBlocks(v).identities[v.viewer]?.slackUserId ?? null;
  const boundDigests = Object.fromEntries(s.bound.evidence.map((e) => [e.ts, e.digest]));
  const boundTs = new Set(s.bound.evidence.map((e) => e.ts));
  const roles = new Map(s.current.evidence.map((e) => [e.ts, e.role]));
  const cited = new Set([...boundTs, ...roles.keys()]);
  const tag = d.humanStatus === 'confirmed' ? ('new_since_confirmed' as const) : ('new_since_reviewed' as const);
  const messages = [...new Set([...Object.keys(observed), ...cited])].sort().map((ts) => {
    const slackUser = authors[ts] ?? null;
    const persona = slackUser ? personaBySlackUser(v, slackUser) : null;
    return {
      ts,
      ref: { kind: 'slack_msg' as const, channel: d.channelId, ts },
      author: persona ? person(v, persona) : { personaId: null, displayName: slackUser ?? '' },
      role: roles.get(ts) ?? null,
      tags: s.materialPending && roles.has(ts) && !boundTs.has(ts) ? [tag] : [],
      changedSinceAnalysis: boundDigests[ts] !== undefined && observed[ts] !== undefined && observed[ts] !== boundDigests[ts],
      deleted: !deletedThread && cited.has(ts) && observed[ts] === undefined,
    };
  });
  const actions = s.allowedActions(v.viewer);
  const setStatusOffered = actions.some((a) => a.action === 'set_status');
  const notice =
    s.materialPending && d.humanBy
      ? d.humanStatus === 'confirmed'
        ? label('reading.notice_changed_after_confirmed', { name: nameOf(v, d.humanBy) })
        : label('reading.notice_changed_after_reviewed', { name: nameOf(v, d.humanBy) })
      : null;
  return {
    ...decisionListItem(v, s),
    thread: {
      ref: { kind: 'slack_thread', channel: d.channelId, rootTs: d.rootTs },
      deleted: deletedThread,
      viewerInThread: viewerSlackId !== null && Object.values(authors).includes(viewerSlackId),
      messages,
    },
    readings: {
      earlier: s.materialPending ? reading(v, s, s.bound, true) : null,
      current: reading(v, s, s.current, !s.materialPending),
      notice,
    },
    setStatus:
      setStatusOffered && s.observation
        ? {
            versionId: s.current.id,
            observationId: s.observation.id,
            heading: s.materialPending ? label('set_status.heading_new_reading') : label('set_status.heading'),
            supersededBy: d.humanStatus === 'superseded' && !s.materialPending ? d.supersededBy : null,
          }
        : null,
    links: visibleLinks(v, d.id, s).map((l) => linkItem(v, l)),
  };
}

// ── Links (SM-2; PC §4.5 headline, K-5, DR4-1) ───────────────────────────────────────────────────
function linkHeadline(l: LinkDerived): LabelRef[] {
  return headlineFor({ humanStatus: l.decision.decision.humanStatus, currentIsMateriallyNewer: l.decision.materialPending, confidence: l.link.confidence });
}

function linkChips(v: View, l: LinkDerived): LabelRef[] {
  const chips: LabelRef[] = [];
  const decided = l.link.decidedBy && l.link.decidedAt ? { name: nameOf(v, l.link.decidedBy), date: dateOf(l.link.decidedAt) } : null;
  if (l.flags.includes('decision_changed')) chips.push(label(l.state === 'rejected' ? 'link.rejected_earlier' : 'link.confirmed_earlier'));
  else if (l.state === 'rejected' && decided) chips.push(label('link.rejected_by', decided));
  else if (l.state === 'confirmed' && decided) chips.push(label('status.confirmed_by', decided));
  if (l.state === 'stale') chips.push(label('link.stale'));
  if (l.flags.includes('decision_changed')) chips.push(label('link.decision_changed'));
  if (l.flags.includes('pr_changed_since_rejected')) chips.push(label('link.pr_changed_since_rejected'));
  if (l.flags.includes('signals_disagree')) chips.push(label('link.signals_disagree'));
  return chips;
}

function latestReadyAssessment(v: View, prNumber: number): AssessmentRow | null {
  return v.read
    .listAssessments()
    .filter((a) => a.prNumber === prNumber && a.status === 'ready')
    .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : b.id - a.id))[0] ?? null;
}

export function linkItem(v: View, l: LinkDerived): LinkItem {
  const assessment = latestReadyAssessment(v, l.link.prNumber);
  const c = assessment ? classify(v, assessment) : null;
  return {
    id: l.link.id,
    decision: { id: l.decision.decision.id, title: l.decision.current.summary },
    pr: prSummary(v, l.link.prNumber, l.link.observedHeadSha),
    state: l.state,
    origin: l.link.origin,
    confidence: l.link.origin === 'user' ? null : l.link.confidence,
    signals: [...l.link.signals],
    rationale: l.link.rationale,
    headline: linkHeadline(l),
    chips: linkChips(v, l),
    flags: l.flags,
    classification: c ? c.chip : null,
    decided: l.link.decidedBy && l.link.decidedAt ? { by: person(v, l.link.decidedBy), at: l.link.decidedAt } : null,
    binding: { decisionVersionId: l.decision.current.id, threadObservationId: l.decision.observation?.id ?? null, prObservationId: l.prObservation?.id ?? null },
    version: l.link.version,
    allowedActions: l.allowedActions(v.viewer),
    evidenceState: l.evidenceState,
    epoch: v.epoch,
  };
}

// ── Impacts (cards; design §5, §6, §13; D1, D3, DR3-4, DR4-6, UD-18) ─────────────────────────────
const changeLabel = (c: AssessmentRow['changedElements'][number]): LabelRef => ruleChangeLabel(c);

const NEXT_ACTION_LINK = {
  update_api_mapping: 'next_action.open_mapping',
  check_response_fields: 'next_action.open_diff',
  run_integration_check: 'next_action.open_pr',
  review_pr: 'next_action.open_pr',
} as const;

function bestLinkForPr(v: View, prNumber: number): LinkDerived | null {
  const rank = (l: LinkDerived) => (l.state === 'confirmed' ? 0 : l.state === 'suggested' ? 1 : 2) * 10 + (l.link.confidence ? CONFIDENCE_RANK[l.link.confidence] : 5);
  return (
    v.read
      .listLinksForPr(prNumber)
      .map((l) => deriveLink(v.derive, l))
      .filter((l): l is LinkDerived => l !== null && l.state !== 'stale')
      .sort((a, b) => rank(a) - rank(b) || a.link.id - b.link.id)[0] ?? null
  );
}

export function impactCard(v: View, s: ImpactState, taskId: number): ImpactCard {
  const a = s.assessment;
  const component = v.read.getComponent(a.componentId)!;
  const mapping = deriveMapping(v.derive, component);
  const c = classify(v, a);
  const certainty = a.uncertainReasons.includes('budget_paused') ? 'impact_uncertain' : c.certainty;
  const op = a.changedElements.find((e) => e.ref.kind === 'contract_op')?.ref;
  const firstEndpoint = v.read.getEndpoints(component.id)[0];
  const endpoint =
    op && op.kind === 'contract_op'
      ? { method: op.method, pathTemplate: op.path }
      : firstEndpoint
        ? { method: firstEndpoint.method, pathTemplate: firstEndpoint.pathTemplate }
        : { method: 'GET' as const, pathTemplate: '/' };
  const relevanceText =
    a.relevance.label === 'relevance_uncertain' ? label('uncertainty.relevance_uncertain') : label(`relevance.${a.relevance.label}`);
  const explanationState =
    a.explanation !== null ? 'ready' : a.status === 'failed' || a.uncertainReasons.includes('explanation_invalid') ? 'failed' : a.uncertainReasons.includes('budget_paused') ? 'budget_paused' : 'drafting';
  const link = bestLinkForPr(v, a.prNumber);
  const flags: ImpactCard['flags'] = [];
  if (a.relevance.label === 'relevance_uncertain') flags.push({ flag: 'relevance_uncertain', label: label('uncertainty.relevance_uncertain') });
  if (certainty === 'impact_uncertain') flags.push({ flag: 'impact_uncertain', label: label('uncertainty.impact_uncertain') });
  if (!mapping.verified) flags.push({ flag: 'dependency_not_verified', label: label('uncertainty.dependency_not_verified') });
  if (s.availability === 'unavailable') flags.push({ flag: 'evidence_unavailable', label: label('uncertainty.evidence_unavailable') });
  if (s.item.updatedSinceReview) flags.push({ flag: 'updated_since_review', label: label('card.updated_since_review') });
  return {
    kind: 'impact',
    cardId: cardIdFor(a.prNumber, a.componentId),
    taskId,
    pr: prSummary(v, a.prNumber, a.prHeadSha),
    component: { id: component.id, name: component.name, status: mapping.sm },
    endpoint,
    relevance: { label: a.relevance.label, signals: [...a.relevance.signals], text: relevanceText },
    impact: {
      assessmentId: a.id,
      status: a.status,
      classification: c.classification,
      classificationChip: c.chip,
      certainty,
      uncertainReasons: [...a.uncertainReasons],
      changedElements: a.changedElements.map((e) => ({ ...e, label: changeLabel(e) })),
      citations: [...a.citations],
      uncertainReads: [...a.uncertainReads],
      explanation: { state: explanationState, text: a.explanation },
      nextActions: a.nextActions.map((action) => ({
        action,
        label: label(`next_action.${action}`),
        linkLabel: label(NEXT_ACTION_LINK[action]),
        ref:
          action === 'check_response_fields'
            ? (a.citations[0]?.ref ?? a.changedElements[0]?.ref ?? null)
            : action === 'update_api_mapping'
              ? null
              : { kind: 'pr' as const, number: a.prNumber },
      })),
    },
    discussion: link
      ? {
          kind: 'linked',
          decision: { id: link.decision.decision.id, title: link.decision.current.summary, status: statusView(v, link.decision) },
          link: {
            id: link.link.id,
            state: link.state,
            confidence: link.link.origin === 'user' ? null : link.link.confidence,
            // Signal C is this task's corroboration on the card only, never in the shared score (R2-15, UD-18).
            signals: [...link.link.signals, ...(a.citations.length > 0 ? (['cited_field_use'] as CardLinkSignal[]) : [])],
            headline: linkHeadline(link),
            chips: linkChips(v, link),
            flags: link.flags,
          },
          moreLinksNotChecked: v.read.listDecisions().filter((d) => {
            const judged = v.read.getLinkByPair(d.id, a.prNumber);
            if (!judged?.judgedAt) return true;
            const judgedVersion = judged.state === 'suggested' || judged.state === 'not_suggested' ? judged.decisionVersionId : judged.aiDecisionVersionId;
            return judgedVersion !== d.currentVersionId;
          }).length,
        }
      : { kind: 'none_found' },
    flags,
    review: {
      itemId: s.item.id,
      state: s.state,
      outcome: s.item.outcome,
      snoozeUntil: s.item.snoozeUntil,
      updatedSinceReview: s.item.updatedSinceReview,
      version: s.item.version,
    },
    allowedActions: s.allowedActions(v.viewer),
    evidenceState: s.evidenceState,
    epoch: v.epoch,
  };
}

export function limitedCard(v: View, taskId: number): LimitedTaskContextCard {
  return { kind: 'limited_task_context', cardId: limitedCardIdFor(taskId), taskId, message: label('card.limited_task_context'), allowedActions: [], evidenceState: 'available', epoch: v.epoch };
}

/** The persona's impact card for (PR, component), with the assessment given or the item's current one. */
export function cardFor(v: View, taskId: number, prNumber: number, componentId: string, assessmentId?: number) {
  const item = v.read.getReviewItemByKey(v.viewer, prNumber, componentId);
  if (!item) return null;
  const assessment = assessmentId === undefined ? null : v.read.getAssessment(assessmentId);
  const shown = assessment?.prNumber === prNumber && assessment.componentId === componentId ? assessment.id : item.currentAssessmentId;
  return impactCard(v, deriveImpact(v.derive, item, shown), taskId);
}

// ── Mappings (SM-5) ──────────────────────────────────────────────────────────────────────────────
export function mappingItem(v: View, s: MappingState): MappingItem {
  const c = s.component;
  return {
    id: c.id,
    name: c.name,
    status: s.sm,
    statusLabel: label(`mapping.${s.sm}`),
    outdatedReason: c.outdatedReason,
    verified: s.verified && c.verifiedBy && c.verifiedAt ? { by: person(v, c.verifiedBy), at: c.verifiedAt } : null,
    paths: v.read.getPaths(c.id),
    endpoints: v.read.getEndpoints(c.id).map((e) => ({ method: e.method, pathTemplate: e.pathTemplate, responseIdentifiers: [...e.responseIdentifiers] })),
    taskIds: v.read.getComponentTaskIds(c.id),
    mappingVersion: c.mappingVersion,
    version: c.version,
    allowedActions: s.allowedActions(v.viewer),
    evidenceState: s.evidenceState,
    epoch: v.epoch,
  };
}

// ── The typed review queue (design §4 projection; R2-9, V2-A, OV4-8, OV5-12, FR-RV-02) ────────────
const ITEM_TAB = { needs_review: 'needs_review', snoozed: 'remind_later', resolved: 'resolved' } as const;

export function impactTask(v: View, item: ReviewItemRow): number | null {
  const cardId = cardIdFor(item.prNumber, item.componentId);
  const states = v.read.listCatchupStates(v.viewer);
  return (
    states.find((s) => s.lastView?.cardIds.includes(cardId))?.taskId ?? v.read.getComponentTaskIds(item.componentId)[0] ?? states[0]?.taskId ?? null
  );
}

export function reviewQueue(v: View, filter: { tab: QueueTab; type: QueueItemType | 'all' }) {
  const all: ReviewQueueItem[] = [];
  for (const item of v.read.listReviewItems(v.viewer)) {
    const taskId = impactTask(v, item);
    if (taskId === null) continue;
    const s = deriveImpact(v.derive, item);
    const card = impactCard(v, s, taskId);
    const uncertain = card.impact.certainty === 'impact_uncertain' || card.relevance.label === 'relevance_uncertain' || s.availability !== 'available';
    all.push({
      type: 'impact',
      tab: ITEM_TAB[s.state],
      uncertain,
      header: {
        typeLabel: label('queue.type.impact'),
        title: card.pr.title,
        prChip: card.pr.stateLabel,
        uncertainty: card.relevance.label === 'relevance_uncertain' ? label('uncertainty.relevance_uncertain') : uncertain ? label('uncertainty.impact_uncertain') : null,
      },
      destination: { screen: 'catchup', taskId, cardId: card.cardId },
      item: card,
    });
  }
  for (const d of v.read.listDecisions()) {
    const s = deriveDecision(v.derive, d);
    const pending = d.humanStatus === null || s.materialPending || s.flags.length > 0;
    const uncertain = s.availability !== 'available' || (d.humanStatus === null && s.current.aiStatus !== 'likely_agreed');
    all.push({
      type: 'decision',
      tab: pending ? 'needs_review' : 'resolved',
      uncertain,
      header: { typeLabel: label('queue.type.decision'), title: s.current.summary, prChip: null, uncertainty: s.availability !== 'available' ? label('uncertainty.evidence_unavailable') : null },
      destination: { screen: 'decisions', decisionId: d.id },
      item: decisionListItem(v, s),
    });
    for (const l of visibleLinks(v, d.id, s)) {
      if (l.state === 'stale') continue;
      const open = l.state === 'suggested' || l.flags.includes('decision_changed') || l.flags.includes('pr_changed_since_rejected');
      const item = linkItem(v, l);
      all.push({
        type: 'link',
        tab: open ? 'needs_review' : 'resolved',
        uncertain: l.availability !== 'available' || l.link.confidence === null || l.link.confidence === 'low',
        header: {
          typeLabel: label('queue.type.link'),
          title: s.current.summary,
          prChip: item.pr.stateLabel,
          uncertainty: item.headline.some((h) => h.key === 'uncertainty.possible_match') ? label('uncertainty.possible_match') : null,
        },
        destination: { screen: 'decisions', decisionId: d.id },
        item,
      });
    }
  }
  const zero = () => ({ all: 0, impact: 0, link: 0, decision: 0 });
  const counts = { needs_review: zero(), remind_later: zero(), resolved: zero() };
  for (const i of all) {
    counts[i.tab].all += 1;
    counts[i.tab][i.type] += 1;
  }
  const order: Record<QueueItemType, number> = { impact: 0, link: 1, decision: 2 };
  const items = all
    .filter((i) => i.tab === filter.tab && (filter.type === 'all' || i.type === filter.type))
    .map((item, index) => ({ item, index }))
    .sort((a, b) => Number(b.item.uncertain) - Number(a.item.uncertain) || order[a.item.type] - order[b.item.type] || a.index - b.index)
    .map((x) => x.item);
  return { counts, items };
}
