// Client-owned sample data for the typed fake API (plan §12: built against a fake until WP5 tier 5.G).
// Synthetic placeholders only, adapted from test/fixtures/dto-samples.ts: no runbook text, no scenario
// literals (INV-20). Every value is validated against the frozen route schemas when the fake serves it.
import type { ActionState, Attribution, PersonRef } from '#shared/dto/common.ts';
import type { Card, ImpactCard } from '#shared/dto/cards.ts';
import type { DecisionDetail, DecisionStatusView, Reading } from '#shared/dto/decisions.ts';
import type { EvidenceResponse } from '#shared/dto/evidence.ts';
import type { LinkItem } from '#shared/dto/links.ts';
import type { MappingItem } from '#shared/dto/mappings.ts';
import type { PrSummary } from '#shared/dto/prs.ts';
import type { RunNotice } from '#shared/dto/runs.ts';
import type { Persona } from '#shared/dto/session.ts';
import type { Task } from '#shared/dto/tasks.ts';
import type { EvidenceState, HumanStatus, ItemAction, RunStatus } from '#shared/enums.ts';
import type { EvidenceRef } from '#shared/evidence.ts';
import { encodeEvidenceRef } from '#shared/evidence.ts';
import type { LabelRef } from '#shared/vocabulary.ts';
import { label } from '#shared/vocabulary.ts';

export const NOW = '2026-11-29T10:00:00.000Z';
export const DAY = 24 * 60 * 60 * 1000;
const ago = (days: number) => new Date(Date.parse(NOW) - days * DAY).toISOString();

export const SHA_A = '0123456789abcdef0123456789abcdef01234567';
export const SHA_B = 'abcdef0123456789abcdef0123456789abcdef01';
export const CHANNEL_API = { id: 'C0SAMPLE01', name: 'sample-api' };
export const CHANNEL_UI = { id: 'C0SAMPLE02', name: 'sample-ui' };
export const REPO = { owner: 'sample-owner', name: 'sample-repo' };
const WORKSPACE = 'https://sample.slack.com';
const repoUrl = `https://github.com/${REPO.owner}/${REPO.name}`;

export const PERSONAS: Persona[] = [
  { id: 'pat', displayName: 'Pat', role: 'Developer' },
  { id: 'riley', displayName: 'Riley', role: 'Lead' },
  { id: 'jordan', displayName: 'Jordan', role: 'Developer' },
];
const person = (id: string): PersonRef => {
  const p = PERSONAS.find((x) => x.id === id);
  return { personaId: id, displayName: p ? p.displayName : id };
};
const by = (id: string, daysAgo: number): Attribution => ({ by: person(id), at: ago(daysAgo) });

export const act = (...names: ItemAction[]): ActionState[] => names.map((action) => ({ action, enabled: true, reason: null, options: null }));
export const REMIND: ActionState = { action: 'remind_later', enabled: true, reason: null, options: ['in_1_hour', 'tomorrow_0900'] };
const blocked = (reason: 'evidence_unavailable' | 'checking_evidence', ...names: ItemAction[]): ActionState[] =>
  names.map((action) => ({ action, enabled: false, reason, options: null }));
export const setStatusAction = (options: HumanStatus[], enabled = true): ActionState => ({
  action: 'set_status',
  enabled,
  reason: enabled ? null : 'evidence_unavailable',
  options,
});

// ── Pull requests ───────────────────────────────────────────────────────────────────────────────────
function pr(number: number, title: string, state: PrSummary['state'], stateLabel: LabelRef, headSha = SHA_A): PrSummary {
  return { number, title, url: `${repoUrl}/pull/${number}`, state, headSha, baseRef: 'main', updatedAt: ago(1), authorName: 'Jordan', stateLabel };
}
export const PRS = {
  rename: pr(12, 'Rename a sample field', 'open', label('pr_state.may_affect_open')),
  optional: pr(15, 'Add an optional sample field', 'draft', label('pr_state.may_affect_open')),
  cleanup: pr(18, 'Experimental sample cleanup', 'closed', label('pr_state.closed_not_merged'), SHA_B),
  rework: pr(21, 'Rework the sample list', 'open', label('pr_state.may_affect_open')),
  merged: pr(22, 'Page the sample list', 'merged', label('pr_state.affects_main_merged')),
};

// ── Decisions ───────────────────────────────────────────────────────────────────────────────────────
const thread = (channel: { id: string }, rootTs: string): EvidenceRef => ({ kind: 'slack_thread', channel: channel.id, rootTs });
const threadUrl = (channel: { id: string }, rootTs: string) => `${WORKSPACE}/archives/${channel.id}/p${rootTs.replace('.', '')}`;

export const STATUS: Record<'dec1' | 'dec2' | 'dec3' | 'dec4', DecisionStatusView> = {
  dec1: {
    sm: 'confirmed',
    aiStatus: 'likely_agreed',
    flags: ['changed_since_confirmed'],
    chips: [label('status.confirmed_by', { name: 'Riley', date: 'Nov 26' }), label('status.changed_since_confirmed')],
  },
  dec2: {
    sm: 'unresolved',
    aiStatus: 'likely_agreed',
    flags: ['changed_since_reviewed'],
    chips: [label('status.marked_unresolved_by', { name: 'Riley', date: 'Nov 26' }), label('status.changed_since_reviewed')],
  },
  dec3: { sm: 'candidate', aiStatus: 'unresolved', flags: [], chips: [label('ai.unresolved')] },
  dec4: { sm: 'confirmed', aiStatus: 'likely_agreed', flags: [], chips: [label('status.confirmed_by', { name: 'Jordan', date: 'Nov 20' })] },
};

interface SeedMessage {
  readonly ts: string;
  readonly author: string | null;
  readonly text: string;
  readonly role: 'proposal' | 'agreement' | 'reaction' | 'change' | null;
  readonly tags?: Array<'new_since_confirmed' | 'new_since_reviewed'>;
  readonly deleted?: boolean;
  readonly changedSinceAnalysis?: boolean;
}

export const MESSAGES: Record<string, { channel: { id: string; name: string }; rootTs: string; messages: SeedMessage[] }> = {
  'DEC-1': {
    channel: CHANNEL_API,
    rootTs: '1764100000.000100',
    messages: [
      { ts: '1764100000.000100', author: 'riley', text: 'Proposal: rename old_label to new_label in the sample response.', role: 'proposal' },
      { ts: '1764100100.000200', author: 'jordan', text: 'Agreed, the client can switch next sprint.', role: 'agreement' },
      { ts: '1764300000.000300', author: null, text: 'Can we keep old_label for one more release?', role: 'change', tags: ['new_since_confirmed'] },
    ],
  },
  'DEC-2': {
    channel: CHANNEL_API,
    rootTs: '1764000000.000100',
    messages: [
      { ts: '1764000000.000100', author: 'riley', text: 'Should the sample list be paged by default?', role: 'proposal' },
      { ts: '1764000100.000200', author: 'jordan', text: '', role: null, deleted: true },
      { ts: '1764350000.000300', author: 'riley', text: 'Pages of 50, starting next release.', role: 'agreement', tags: ['new_since_reviewed'] },
    ],
  },
  'DEC-3': {
    channel: CHANNEL_UI,
    rootTs: '1764200000.000100',
    messages: [
      { ts: '1764200000.000100', author: 'jordan', text: 'Should we add an optional flag to the sample response?', role: 'proposal' },
      { ts: '1764200100.000200', author: 'riley', text: 'Maybe, once the client checks whether it depends on its absence.', role: null },
    ],
  },
  'DEC-4': { channel: CHANNEL_API, rootTs: '1763900000.000100', messages: [] },
};

function reading(versionId: number, heading: LabelRef, summary: string, extra: Partial<Reading> = {}): Reading {
  return { versionId, heading, byline: null, summary, aiStatus: 'likely_agreed', aiLabel: label('ai.likely_agreed'), humanStatus: null, attribution: null, supersededBy: null, ...extra };
}

// ── Links ───────────────────────────────────────────────────────────────────────────────────────────
const POSSIBLE = [label('uncertainty.possible_match'), label('uncertainty.not_confirmed_connection')];

function link(id: number, decision: { id: string; title: string }, p: PrSummary, o: Partial<LinkItem>, epoch: number): LinkItem {
  return {
    id,
    decision,
    pr: p,
    state: 'suggested',
    origin: 'ai',
    confidence: 'medium',
    signals: ['endpoint_overlap', 'timing'],
    rationale: 'The pull request changes the endpoint the decision names.',
    headline: POSSIBLE,
    chips: [],
    flags: [],
    classification: { label: label('classification.potentially_breaking'), tone: 'normal' },
    decided: null,
    binding: { decisionVersionId: id * 10, threadObservationId: id * 10 + 1, prObservationId: id * 10 + 2 },
    version: 1,
    allowedActions: act('confirm_link', 'reject_link'),
    evidenceState: 'available',
    epoch,
    ...o,
  };
}

export function seedLinks(epoch: number): LinkItem[] {
  const dec1 = { id: 'DEC-1', title: 'Rename old_label to new_label in the sample response' };
  const dec2 = { id: 'DEC-2', title: 'Page the sample list by default' };
  const dec3 = { id: 'DEC-3', title: 'Add an optional flag to the sample response' };
  return [
    link(5, dec1, PRS.rename, {
      state: 'confirmed',
      confidence: 'high',
      signals: ['explicit_reference', 'endpoint_overlap'],
      headline: [label('link.headline_decision_changed')],
      chips: [label('link.confirmed_earlier'), label('link.decision_changed')],
      flags: ['decision_changed'],
      decided: by('riley', 3),
      version: 2,
      allowedActions: act('confirm_link', 'reject_link', 'undo'),
    }, epoch),
    link(6, dec2, PRS.rework, {
      state: 'rejected',
      confidence: 'high',
      signals: ['explicit_reference', 'endpoint_overlap'],
      headline: [label('uncertainty.possible_match')],
      chips: [label('link.rejected_earlier'), label('link.decision_changed'), label('link.pr_changed_since_rejected')],
      flags: ['decision_changed', 'pr_changed_since_rejected'],
      decided: by('riley', 4),
      version: 3,
    }, epoch),
    link(7, dec2, PRS.merged, {
      state: 'confirmed',
      chips: [label('link.confirmed_earlier'), label('link.decision_changed')],
      flags: ['decision_changed'],
      classification: { label: label('classification.non_breaking'), tone: 'normal' },
      decided: by('jordan', 5),
      version: 2,
    }, epoch),
    link(8, dec2, PRS.cleanup, {
      classification: { label: label('classification.potentially_breaking'), tone: 'neutral' },
      confidence: 'low',
      signals: ['timing'],
    }, epoch),
    link(9, dec3, PRS.optional, { signals: ['endpoint_overlap', 'timing'] }, epoch),
  ];
}

export function seedDecisions(epoch: number, links: LinkItem[]): DecisionDetail[] {
  const linksFor = (id: string) => links.filter((l) => l.decision.id === id);
  const detail = (id: string, title: string, o: Partial<DecisionDetail> & Pick<DecisionDetail, 'readings' | 'status'>): DecisionDetail => {
    const m = MESSAGES[id];
    if (!m) throw new Error(`no messages for ${id}`);
    return {
      id,
      title,
      channel: m.channel,
      rootTs: m.rootTs,
      threadUrl: threadUrl(m.channel, m.rootTs),
      thread: {
        ref: thread(m.channel, m.rootTs),
        deleted: false,
        viewerInThread: true,
        messages: m.messages.map((msg) => ({
          ts: msg.ts,
          ref: { kind: 'slack_msg', channel: m.channel.id, ts: msg.ts },
          author: msg.author ? person(msg.author) : { personaId: null, displayName: 'Guest' },
          role: msg.role,
          tags: msg.tags ?? [],
          changedSinceAnalysis: msg.changedSinceAnalysis ?? false,
          deleted: msg.deleted ?? false,
        })),
      },
      setStatus: null,
      links: linksFor(id),
      version: 1,
      allowedActions: [],
      evidenceState: 'available',
      epoch,
      ...o,
    };
  };
  const three: HumanStatus[] = ['confirmed', 'unresolved', 'not_a_decision'];
  return [
    detail('DEC-1', 'Rename old_label to new_label in the sample response', {
      readings: {
        earlier: reading(10, label('reading.confirmed'), 'Rename old_label to new_label.', {
          byline: label('reading.confirmed_by', { name: 'Riley', date: 'Nov 26' }),
          humanStatus: 'confirmed',
          attribution: by('riley', 3),
        }),
        current: reading(11, label('reading.new_ai'), 'Rename old_label to new_label, keeping old_label for one release.'),
        notice: label('reading.notice_changed_after_confirmed', { name: 'Riley' }),
      },
      setStatus: { versionId: 11, observationId: 51, heading: label('set_status.heading_new_reading'), supersededBy: null },
      status: STATUS.dec1,
      version: 4,
      allowedActions: [setStatusAction(three), ...act('undo')],
    }),
    detail('DEC-2', 'Page the sample list by default', {
      readings: {
        earlier: reading(20, label('reading.marked_unresolved_by', { name: 'Riley', date: 'Nov 26' }), 'Whether to page the sample list is open.', {
          aiStatus: 'unresolved',
          aiLabel: label('ai.unresolved'),
          humanStatus: 'unresolved',
          attribution: by('riley', 3),
        }),
        current: reading(21, label('reading.new_ai'), 'Page the sample list in pages of 50 from the next release.'),
        notice: label('reading.notice_changed_after_reviewed', { name: 'Riley' }),
      },
      setStatus: { versionId: 21, observationId: 52, heading: label('set_status.heading_new_reading'), supersededBy: null },
      status: STATUS.dec2,
      version: 3,
      allowedActions: [setStatusAction(three)],
    }),
    detail('DEC-3', 'Add an optional flag to the sample response', {
      thread: {
        ref: thread(CHANNEL_UI, MESSAGES['DEC-3']!.rootTs),
        deleted: false,
        viewerInThread: false,
        messages: (MESSAGES['DEC-3']!.messages).map((msg) => ({
          ts: msg.ts,
          ref: { kind: 'slack_msg' as const, channel: CHANNEL_UI.id, ts: msg.ts },
          author: msg.author ? person(msg.author) : { personaId: null, displayName: 'Guest' },
          role: msg.role,
          tags: [],
          changedSinceAnalysis: false,
          deleted: false,
        })),
      },
      readings: {
        earlier: null,
        current: reading(30, label('reading.new_ai'), 'Whether to add the optional flag is still open.', { aiStatus: 'unresolved', aiLabel: label('ai.unresolved') }),
        notice: null,
      },
      setStatus: { versionId: 30, observationId: 53, heading: label('set_status.heading'), supersededBy: null },
      status: STATUS.dec3,
      allowedActions: [setStatusAction([...three, 'superseded'])],
    }),
    detail('DEC-4', 'Retire the legacy sample endpoint', {
      thread: { ref: thread(CHANNEL_API, MESSAGES['DEC-4']!.rootTs), deleted: true, viewerInThread: true, messages: [] },
      readings: {
        earlier: null,
        current: reading(40, label('reading.confirmed'), 'Retire the legacy sample endpoint after the next release.', {
          byline: label('reading.confirmed_by', { name: 'Jordan', date: 'Nov 20' }),
          humanStatus: 'confirmed',
          attribution: by('jordan', 9),
        }),
        notice: null,
      },
      setStatus: { versionId: 40, observationId: 54, heading: label('set_status.heading'), supersededBy: null },
      status: STATUS.dec4,
      version: 2,
      allowedActions: [setStatusAction(['confirmed', 'unresolved', 'not_a_decision', 'superseded'])],
    }),
  ];
}

// ── Mappings ────────────────────────────────────────────────────────────────────────────────────────
export function seedMappings(epoch: number): MappingItem[] {
  return [
    {
      id: 'cmp-card',
      name: 'SampleCard',
      status: 'verified',
      statusLabel: label('mapping.verified'),
      outdatedReason: null,
      verified: by('riley', 6),
      paths: ['src/SampleCard.tsx'],
      endpoints: [{ method: 'GET', pathTemplate: '/samples/{id}', responseIdentifiers: ['sample', 'useSample'] }],
      taskIds: [1],
      mappingVersion: 2,
      version: 5,
      allowedActions: act('edit_mapping', 'unverify_mapping', 'remove_mapping'),
      evidenceState: 'available',
      epoch,
    },
    {
      id: 'cmp-list',
      name: 'SampleList',
      status: 'outdated',
      statusLabel: label('mapping.outdated'),
      outdatedReason: 'A response identifier changed since it was verified.',
      verified: null,
      paths: ['src/SampleList.tsx'],
      endpoints: [{ method: 'GET', pathTemplate: '/samples', responseIdentifiers: ['samples'] }],
      taskIds: [1],
      mappingVersion: 3,
      version: 4,
      allowedActions: act('edit_mapping', 'remove_mapping'),
      evidenceState: 'available',
      epoch,
    },
  ];
}

// ── Tasks and catch-up plans ────────────────────────────────────────────────────────────────────────
export function seedTasks(): Task[] {
  return [
    { id: 1, title: 'Show the sample card', url: `${repoUrl}/issues/1`, components: [{ id: 'cmp-card', name: 'SampleCard', status: 'verified' }], windowStart: ago(3), lastCatchupAt: ago(1) },
    { id: 2, title: 'Sketch the sample settings', url: `${repoUrl}/issues/2`, components: [], windowStart: null, lastCatchupAt: null },
    { id: 3, title: 'Polish the sample list', url: `${repoUrl}/issues/3`, components: [{ id: 'cmp-list', name: 'SampleList', status: 'not_verified' }], windowStart: ago(3), lastCatchupAt: ago(1) },
  ];
}

const contractRef = (method: 'GET', path: string): EvidenceRef => ({ kind: 'contract_op', sha: SHA_A, method, path });
const fileRef = (path: string, line: number): EvidenceRef => ({ kind: 'file_lines', path, sha: SHA_A, start: line, end: line });

interface CardSeed {
  readonly cardId: string;
  readonly itemId: number;
  readonly assessmentId: number;
  readonly pr: PrSummary;
  readonly evidenceState: EvidenceState;
}

function impactBase(s: CardSeed, epoch: number, o: Partial<ImpactCard>): ImpactCard {
  const resolving = s.evidenceState === 'available' || s.evidenceState === 'changed';
  const reason = s.evidenceState === 'expired' ? 'checking_evidence' : 'evidence_unavailable';
  const allowedActions: ActionState[] = resolving
    ? [...act('confirm', 'not_relevant'), REMIND, ...act('dismiss')]
    : [...blocked(reason, 'confirm', 'not_relevant'), REMIND, ...blocked(reason, 'dismiss'), ...act('retry_evidence')];
  return {
    kind: 'impact',
    cardId: s.cardId,
    taskId: 1,
    pr: s.pr,
    component: { id: 'cmp-card', name: 'SampleCard', status: 'verified' },
    endpoint: { method: 'GET', pathTemplate: '/samples/{id}' },
    relevance: { label: 'high', signals: ['contract_change', 'field_overlap'], text: label('relevance.high') },
    impact: {
      assessmentId: s.assessmentId,
      status: 'ready',
      classification: 'potentially_breaking',
      classificationChip: { label: label('classification.potentially_breaking'), tone: 'normal' },
      certainty: 'cited',
      uncertainReasons: [],
      changedElements: [
        {
          kind: 'renamed_field',
          old: 'old_label',
          new: 'new_label',
          possibleRename: true,
          label: label('change.possible_rename', { old: 'old_label', new: 'new_label' }),
          ref: contractRef('GET', '/samples/{id}'),
        },
      ],
      citations: [
        {
          field: 'old_label',
          receiver: 'sample',
          path: 'src/SampleCard.tsx',
          startLine: 42,
          endLine: 42,
          componentSha: SHA_A,
          blobSha: SHA_B,
          digest: 'f'.repeat(64),
          ref: fileRef('src/SampleCard.tsx', 42),
        },
      ],
      uncertainReads: [],
      explanation: { state: 'ready', text: 'The component reads sample.old_label on line 42, which the PR renames, so the label would render empty.' },
      nextActions: [
        { action: 'check_response_fields', label: label('next_action.check_response_fields'), linkLabel: label('next_action.open_diff'), ref: { kind: 'pr_hunk', number: s.pr.number, headSha: s.pr.headSha, path: 'api/contract.yaml', hunkIndex: 0 } },
        { action: 'update_api_mapping', label: label('next_action.update_api_mapping'), linkLabel: label('next_action.open_mapping'), ref: null },
      ],
    },
    discussion: { kind: 'none_found' },
    flags: [],
    review: { itemId: s.itemId, state: 'needs_review', outcome: null, snoozeUntil: null, updatedSinceReview: false, version: 1 },
    allowedActions,
    evidenceState: s.evidenceState,
    epoch,
    ...o,
  };
}

/** Task 1's catch-up result, in relevance order. */
export function seedTask1Cards(epoch: number, links: LinkItem[]): ImpactCard[] {
  const l5 = links.find((l) => l.id === 5)!;
  const l9 = links.find((l) => l.id === 9)!;
  const a = impactBase({ cardId: '12:cmp-card', itemId: 21, assessmentId: 9, pr: PRS.rename, evidenceState: 'available' }, epoch, {
    discussion: {
      kind: 'linked',
      decision: { id: 'DEC-1', title: 'Rename old_label to new_label in the sample response', status: STATUS.dec1 },
      link: { id: l5.id, state: l5.state, confidence: l5.confidence, signals: [...l5.signals, 'cited_field_use'], headline: l5.headline, chips: l5.chips, flags: l5.flags },
      moreLinksNotChecked: 0,
    },
    flags: [{ flag: 'updated_since_review', label: label('card.updated_since_review') }],
    review: { itemId: 21, state: 'needs_review', outcome: null, snoozeUntil: null, updatedSinceReview: true, version: 2 },
  });
  const base = impactBase({ cardId: '15:cmp-card', itemId: 22, assessmentId: 10, pr: PRS.optional, evidenceState: 'expired' }, epoch, {});
  const b: ImpactCard = {
    ...base,
    relevance: { label: 'medium', signals: ['endpoint_ref'], text: label('relevance.medium') },
    impact: {
      ...base.impact,
      classification: 'non_breaking',
      classificationChip: { label: label('classification.non_breaking'), tone: 'normal' },
      changedElements: [{ kind: 'added_field', old: null, new: 'is_optional', possibleRename: false, label: label('change.added_field', { new: 'is_optional' }), ref: contractRef('GET', '/samples/{id}') }],
      citations: [],
      explanation: { state: 'ready', text: 'The PR adds an optional field; the component does not read it yet.' },
      nextActions: [],
    },
    discussion: {
      kind: 'linked',
      decision: { id: 'DEC-3', title: 'Add an optional flag to the sample response', status: STATUS.dec3 },
      link: { id: l9.id, state: l9.state, confidence: l9.confidence, signals: l9.signals, headline: l9.headline, chips: l9.chips, flags: l9.flags },
      moreLinksNotChecked: 2,
    },
  };
  const cBase = impactBase({ cardId: '18:cmp-card', itemId: 23, assessmentId: 11, pr: PRS.cleanup, evidenceState: 'unavailable' }, epoch, {});
  const c: ImpactCard = {
    ...cBase,
    relevance: { label: 'relevance_uncertain', signals: ['component_ref'], text: label('uncertainty.relevance_uncertain') },
    impact: {
      ...cBase.impact,
      classificationChip: { label: label('classification.potentially_breaking'), tone: 'neutral' },
      certainty: 'impact_uncertain',
      uncertainReasons: ['patch_missing'],
      citations: [],
      explanation: { state: 'dropped', text: null },
      nextActions: [],
    },
    discussion: { kind: 'none_found' },
    flags: [
      { flag: 'impact_uncertain', label: label('uncertainty.impact_uncertain') },
      { flag: 'evidence_unavailable', label: label('uncertainty.evidence_unavailable') },
    ],
  };
  return [a, b, c];
}

export interface RunPlan {
  cards: Card[];
  status: Extract<RunStatus, 'ready' | 'partial' | 'failed'>;
  notices: RunNotice[];
  /** Order in which cards finish; the snapshot always lists finished cards in relevance order (D3). */
  arrival: string[];
  knownThreads: { refreshed: number; total: number } | null;
}

export function seedPlans(epoch: number, links: LinkItem[]): Map<number, RunPlan> {
  const task1 = seedTask1Cards(epoch, links);
  return new Map<number, RunPlan>([
    [1, { cards: task1, status: 'ready', notices: [], arrival: task1.map((c) => c.cardId), knownThreads: { refreshed: 10, total: 11 } }],
    [
      2,
      {
        cards: [{ kind: 'limited_task_context', cardId: 'task-2:limited', taskId: 2, message: label('card.limited_task_context'), allowedActions: [], evidenceState: 'available', epoch }],
        status: 'ready',
        notices: [],
        arrival: ['task-2:limited'],
        knownThreads: null,
      },
    ],
    [3, { cards: [], status: 'ready', notices: [], arrival: [], knownThreads: { refreshed: 4, total: 4 } }],
  ]);
}

/** The DR3-3 banner for a Partial run, one line per reason. */
export function partialNotice(reasons: Array<'slack_unreachable' | 'github_unreachable' | 'slack_history_too_long' | 'newer_results_arrived'>, date = 'Nov 26'): RunNotice {
  const line: Record<(typeof reasons)[number], LabelRef> = {
    slack_unreachable: label('partial.slack_unreachable'),
    github_unreachable: label('partial.github_unreachable'),
    slack_history_too_long: label('partial.slack_history_too_long'),
    newer_results_arrived: label('partial.newer_results'),
  };
  return {
    kind: 'partial',
    reasons,
    nextCatchupFrom: ago(3),
    lines: [label('partial.heading'), ...reasons.map((r) => line[r]), label('partial.nothing_skipped', { date })],
  };
}

// ── Evidence excerpts ───────────────────────────────────────────────────────────────────────────────
export function evidenceFor(ref: EvidenceRef, unavailable: ReadonlySet<string>, deleted: ReadonlySet<string>): EvidenceResponse {
  const key = encodeEvidenceRef(ref);
  if (unavailable.has(key)) return { ref, availability: 'unavailable', deleted: false, digestStatus: 'unavailable', excerpt: null, openOriginal: null };
  const original = (url: string) => ({ url, needsAccess: true as const });
  if (deleted.has(key)) return { ref, availability: 'available', deleted: true, digestStatus: 'same', excerpt: null, openOriginal: null };
  switch (ref.kind) {
    case 'pr': {
      const p = Object.values(PRS).find((x) => x.number === ref.number);
      return { ref, availability: 'available', deleted: false, digestStatus: 'same', excerpt: { kind: 'pr', number: ref.number, title: p?.title ?? 'Sample PR', state: p?.state ?? 'open' }, openOriginal: original(`${repoUrl}/pull/${ref.number}`) };
    }
    case 'pr_hunk':
      return {
        ref,
        availability: 'available',
        deleted: false,
        digestStatus: 'same',
        excerpt: {
          kind: 'diff',
          path: ref.path,
          header: '@@ -100,4 +100,4 @@',
          lines: [
            { type: 'context', text: '      properties:', oldNo: 100, newNo: 100 },
            { type: 'remove', text: '        old_label:', oldNo: 101, newNo: null },
            { type: 'add', text: '        new_label:', oldNo: null, newNo: 101 },
            { type: 'context', text: '          type: string', oldNo: 102, newNo: 102 },
          ],
        },
        openOriginal: original(`${repoUrl}/pull/${ref.number}/files`),
      };
    case 'file_lines':
      return {
        ref,
        availability: 'available',
        deleted: false,
        digestStatus: 'same',
        excerpt: {
          kind: 'code',
          path: ref.path,
          sha: ref.sha,
          lines: [
            { no: ref.start - 1, text: '  const sample = useSample(id);', highlight: false },
            { no: ref.start, text: "  const title = sample.old_label || 'Untitled';", highlight: true },
            { no: ref.start + 1, text: '  return <h2>{title}</h2>;', highlight: false },
          ],
        },
        openOriginal: original(`${repoUrl}/blob/${ref.sha}/${ref.path}#L${ref.start}`),
      };
    case 'contract_op':
      return {
        ref,
        availability: 'available',
        deleted: false,
        digestStatus: 'same',
        excerpt: {
          kind: 'contract',
          method: ref.method,
          path: ref.path,
          lines: [
            { type: 'context', text: 'properties:' },
            { type: 'remove', text: '  old_label: { type: string }' },
            { type: 'add', text: '  new_label: { type: string }' },
          ],
        },
        openOriginal: original(`${repoUrl}/blob/${ref.sha}/api/contract.yaml`),
      };
    case 'slack_thread':
    case 'slack_msg': {
      const entry = Object.values(MESSAGES).find((m) => m.channel.id === ref.channel && (ref.kind === 'slack_thread' ? m.rootTs === ref.rootTs : m.messages.some((x) => x.ts === ref.ts)));
      const messages = (entry?.messages ?? []).filter((m) => ref.kind === 'slack_thread' || m.ts === ref.ts);
      return {
        ref,
        availability: 'available',
        deleted: false,
        digestStatus: 'same',
        excerpt: {
          kind: 'slack',
          messages: messages.map((m) => ({
            ts: m.ts,
            author: m.author ? { personaId: m.author, displayName: person(m.author).displayName } : { personaId: null, displayName: 'Guest' },
            text: m.deleted ? '' : m.text,
            edited: false,
            deleted: m.deleted ?? false,
            reactions: m.role === 'agreement' ? [{ name: 'white_check_mark', users: [person('riley')] }] : [],
          })),
        },
        openOriginal: entry ? original(threadUrl(entry.channel, entry.rootTs)) : null,
      };
    }
  }
}

export function refKey(ref: EvidenceRef): string {
  return encodeEvidenceRef(ref);
}
export const UNAVAILABLE_REFS: EvidenceRef[] = [{ kind: 'pr', number: PRS.cleanup.number }];
