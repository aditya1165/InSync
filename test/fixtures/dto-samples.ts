// One valid sample per route request and response (plan §6 "every DTO round-trips a sample"). These are
// synthetic test values, not scenario data: the names and IDs here are placeholders, never runbook text.
import type { RouteName } from '#shared/routes.ts';
import { label } from '#shared/vocabulary.ts';

const NOW = '2026-11-29T10:00:00.000Z';
const EARLIER = '2026-11-28T09:00:00.000Z';
const SHA = '0123456789abcdef0123456789abcdef01234567';
const DIGEST = 'f'.repeat(64);
const RUN = '7d4f4a8e-3c1b-4b8e-9f43-2a6d5c0e9b11';
const CH = 'C0SAMPLE01';
const TS = '1764400000.000100';
const person = { personaId: 'pat', displayName: 'Pat' };
const available = { evidenceState: 'available' as const, epoch: 3 };

const actions = (...names: string[]) => names.map((action) => ({ action, enabled: true, reason: null, options: null }));

const pr = {
  number: 12,
  title: 'Sample PR',
  url: 'https://github.com/sample-owner/sample-repo/pull/12',
  state: 'open',
  headSha: SHA,
  baseRef: 'main',
  updatedAt: NOW,
  authorName: 'Pat',
  stateLabel: label('pr_state.may_affect_open'),
};

const statusView = {
  sm: 'confirmed',
  aiStatus: 'likely_agreed',
  flags: ['changed_since_confirmed'],
  chips: [label('status.confirmed_by', { name: 'Pat', date: 'Nov 28' }), label('status.changed_since_confirmed')],
};

const linkItem = {
  id: 5,
  decision: { id: 'DEC-1', title: 'Rename a field' },
  pr,
  state: 'suggested',
  origin: 'ai',
  confidence: 'high',
  signals: ['explicit_reference', 'endpoint_overlap'],
  rationale: 'The PR implements the decision.',
  headline: [label('uncertainty.possible_match'), label('uncertainty.not_confirmed_connection')],
  chips: [],
  flags: [],
  classification: { label: label('classification.potentially_breaking'), tone: 'normal' },
  decided: null,
  binding: { decisionVersionId: 2, threadObservationId: 3, prObservationId: 4 },
  version: 1,
  allowedActions: actions('confirm_link', 'reject_link'),
  ...available,
};

const decisionListItem = {
  id: 'DEC-1',
  title: 'Rename a field',
  channel: { id: CH, name: 'sample-channel' },
  rootTs: TS,
  threadUrl: `https://sample.slack.com/archives/${CH}/p1764400000000100`,
  status: statusView,
  linkedPrs: [{ linkId: 5, number: 12, chips: [label('link.confirmed_earlier'), label('link.decision_changed')] }],
  version: 4,
  allowedActions: [{ action: 'set_status', enabled: true, reason: null, options: ['confirmed', 'unresolved', 'not_a_decision'] }],
  ...available,
};

const reading = {
  versionId: 2,
  heading: label('reading.new_ai'),
  byline: null,
  summary: 'Rename a field',
  aiStatus: 'likely_agreed',
  aiLabel: label('ai.likely_agreed'),
  humanStatus: null,
  attribution: null,
  supersededBy: null,
};

const decisionDetail = {
  id: 'DEC-1',
  title: 'Rename a field',
  channel: { id: CH, name: 'sample-channel' },
  rootTs: TS,
  threadUrl: `https://sample.slack.com/archives/${CH}/p1764400000000100`,
  thread: {
    ref: { kind: 'slack_thread', channel: CH, rootTs: TS },
    deleted: false,
    viewerInThread: false,
    messages: [
      { ts: TS, ref: { kind: 'slack_msg', channel: CH, ts: TS }, author: person, role: 'proposal', tags: [], changedSinceAnalysis: false, deleted: false },
      { ts: '1764400100.000200', ref: { kind: 'slack_msg', channel: CH, ts: '1764400100.000200' }, author: { personaId: null, displayName: 'Guest' }, role: 'agreement', tags: ['new_since_confirmed'], changedSinceAnalysis: false, deleted: false },
    ],
  },
  readings: {
    earlier: { ...reading, versionId: 1, heading: label('reading.confirmed'), byline: label('reading.confirmed_by', { name: 'Pat', date: 'Nov 28' }), humanStatus: 'confirmed', attribution: { by: person, at: EARLIER } },
    current: reading,
    notice: label('reading.notice_changed_after_confirmed', { name: 'Pat' }),
  },
  setStatus: { versionId: 2, observationId: 3, heading: label('set_status.heading_new_reading'), supersededBy: null },
  links: [linkItem],
  status: statusView,
  version: 4,
  allowedActions: [{ action: 'set_status', enabled: true, reason: null, options: ['confirmed', 'unresolved', 'not_a_decision'] }],
  ...available,
};

const impactCard = {
  kind: 'impact',
  cardId: '12:cmp-sample',
  taskId: 1,
  pr,
  component: { id: 'cmp-sample', name: 'SampleComponent', status: 'verified' },
  endpoint: { method: 'GET', pathTemplate: '/samples/{id}' },
  relevance: { label: 'high', signals: ['contract_change'], text: label('relevance.high') },
  impact: {
    assessmentId: 9,
    status: 'ready',
    classification: 'potentially_breaking',
    classificationChip: { label: label('classification.potentially_breaking'), tone: 'normal' },
    certainty: 'cited',
    uncertainReasons: [],
    changedElements: [
      { kind: 'renamed_field', old: 'old_name', new: 'new_name', possibleRename: false, label: label('change.renamed_field', { old: 'old_name', new: 'new_name' }), ref: { kind: 'contract_op', sha: SHA, method: 'GET', path: '/samples/{id}' } },
    ],
    citations: [
      { field: 'old_name', receiver: 'sample', path: 'src/Sample.tsx', startLine: 10, endLine: 10, componentSha: SHA, blobSha: SHA, digest: DIGEST, ref: { kind: 'file_lines', path: 'src/Sample.tsx', sha: SHA, start: 10, end: 10 } },
    ],
    uncertainReads: [],
    explanation: { state: 'ready', text: 'The component reads the renamed field.' },
    nextActions: [{ action: 'check_response_fields', label: label('next_action.check_response_fields'), linkLabel: label('next_action.open_diff'), ref: { kind: 'pr_hunk', number: 12, headSha: SHA, path: 'api/contract.yaml', hunkIndex: 0 } }],
  },
  discussion: {
    kind: 'linked',
    decision: { id: 'DEC-1', title: 'Rename a field', status: statusView },
    link: { id: 5, state: 'suggested', confidence: 'high', signals: ['explicit_reference', 'endpoint_overlap', 'cited_field_use'], headline: [label('uncertainty.possible_match')], chips: [], flags: [] },
    moreLinksNotChecked: 0,
  },
  flags: [{ flag: 'updated_since_review', label: label('card.updated_since_review') }],
  review: { itemId: 21, state: 'needs_review', outcome: null, snoozeUntil: null, updatedSinceReview: true, version: 2 },
  allowedActions: [...actions('confirm', 'not_relevant', 'dismiss'), { action: 'remind_later', enabled: true, reason: null, options: ['in_1_hour', 'tomorrow_0900'] }],
  ...available,
};

const limitedCard = { kind: 'limited_task_context', cardId: 'task-2:limited', taskId: 2, message: label('card.limited_task_context'), allowedActions: [], ...available };

const mappingItem = {
  id: 'cmp-sample',
  name: 'SampleComponent',
  status: 'verified',
  statusLabel: label('mapping.verified'),
  outdatedReason: null,
  verified: { by: person, at: EARLIER },
  paths: ['src/Sample.tsx'],
  endpoints: [{ method: 'GET', pathTemplate: '/samples/{id}', responseIdentifiers: ['sample', 'useSample'] }],
  taskIds: [1],
  mappingVersion: 2,
  version: 5,
  allowedActions: actions('edit_mapping', 'unverify_mapping', 'remove_mapping'),
  ...available,
};

const coverage = { slackThreadsSince: EARLIER, knownThreads: { refreshed: 10, total: 11 }, labels: [label('catchup.slack_coverage', { date: 'Nov 28' }), label('catchup.known_threads', { refreshed: 10, total: 11 })] };
const window = { since: EARLIER, until: NOW, kind: 'automatic' };
const partial = {
  kind: 'partial',
  reasons: ['github_unreachable'],
  nextCatchupFrom: EARLIER,
  lines: [label('partial.heading'), label('partial.github_unreachable'), label('partial.nothing_skipped', { date: 'Nov 28' })],
};
const me = { persona: { id: 'pat', displayName: 'Pat', role: 'Developer' }, admin: false, epoch: 3, mode: 'fixture', studyLocked: false };
const adminState = { mode: 'fixture', variant: 'none', epoch: 3, studyPersonaId: null, availableModes: ['fixture'], spend: { day: '2026-11-29', settledUsd: 0.12, reservedUsd: 0.01, capUsd: 2 }, warnings: [] };
const counts = { all: 3, impact: 1, link: 1, decision: 1 };
const zero = { all: 0, impact: 0, link: 0, decision: 0 };
const header = (typeKey: 'queue.type.impact' | 'queue.type.link' | 'queue.type.decision') => ({ typeLabel: label(typeKey), title: 'Sample', prChip: label('pr_state.may_affect_open'), uncertainty: null });

export interface RouteSample {
  readonly params?: unknown;
  readonly query?: unknown;
  readonly body?: unknown;
  readonly response?: unknown;
}

export const DTO_SAMPLES: Record<RouteName, RouteSample> = {
  login: { body: { accessCode: 'sample-code' }, response: { ...me, persona: null } },
  personas: { response: { personas: [{ id: 'pat', displayName: 'Pat', role: 'Developer' }], lockedPersonaId: null } },
  selectPersona: { body: { personaId: 'pat' }, response: me },
  me: { response: me },
  logout: {},
  tasks: {
    response: {
      tasks: [{ id: 1, title: 'Sample task', url: 'https://github.com/sample-owner/sample-repo/issues/1', components: [{ id: 'cmp-sample', name: 'SampleComponent', status: 'verified' }], windowStart: EARLIER, lastCatchupAt: null }],
      repo: { owner: 'sample-owner', name: 'sample-repo' },
      epoch: 3,
    },
  },
  startCatchup: { body: { taskId: 1, since: EARLIER }, response: { runId: RUN } },
  latestCatchup: { query: { taskId: 1 }, response: { taskId: 1, runId: RUN, status: 'partial', cards: [impactCard, limitedCard], notices: [partial], window, coverage, updatedAt: NOW, epoch: 3 } },
  startScan: { body: {}, response: { runId: RUN } },
  run: {
    params: { id: RUN },
    response: {
      runId: RUN,
      kind: 'catchup',
      taskId: 1,
      status: 'running',
      stages: [
        { name: 'resolving_task', label: label('stage.resolving_task'), status: 'done' },
        { name: 'reading_sources', label: label('stage.reading_sources'), status: 'running' },
      ],
      cards: [impactCard],
      notices: [{ kind: 'budget_paused', label: label('budget.paused') }],
      window,
      coverage,
      scan: null,
      startedAt: NOW,
      finishedAt: null,
      epoch: 3,
    },
  },
  updates: {
    query: { since: EARLIER },
    response: {
      window: { since: EARLIER, until: NOW },
      prs: [pr],
      threads: [{ channel: { id: CH, name: 'sample-channel' }, ref: { kind: 'slack_thread', channel: CH, rootTs: TS }, url: `https://sample.slack.com/archives/${CH}/p1764400000000100`, startedAt: EARLIER, latestReplyAt: NOW, replyCount: 2 }],
      epoch: 3,
    },
  },
  assessment: { params: { id: 9 }, response: { assessmentId: 9, pr: impactCard.pr, component: impactCard.component, endpoint: impactCard.endpoint, impact: impactCard.impact } },
  retryAssessment: { body: { prNumber: 12, componentId: 'cmp-sample', taskId: 1, runId: RUN }, response: { runId: RUN } },
  evidence: {
    params: { ref: 'eyJraW5kIjoicHIiLCJudW1iZXIiOjEyfQ' },
    response: {
      ref: { kind: 'slack_thread', channel: CH, rootTs: TS },
      availability: 'available',
      deleted: false,
      digestStatus: 'changed',
      excerpt: { kind: 'slack', messages: [{ ts: TS, author: person, text: 'A sample message.', edited: true, deleted: false, reactions: [{ name: 'white_check_mark', users: [person] }] }] },
      openOriginal: { url: `https://sample.slack.com/archives/${CH}/p1764400000000100`, needsAccess: true },
    },
  },
  retryEvidence: { body: { itemRef: { type: 'link', id: '5' }, epoch: 3 }, response: { evidenceState: 'available', item: linkItem, epoch: 3 } },
  decisions: { response: { decisions: [decisionListItem], channels: [{ id: CH, name: 'sample-channel' }], lastScan: { runId: RUN, finishedAt: NOW }, epoch: 3 } },
  decision: { params: { id: 'DEC-1' }, response: decisionDetail },
  setDecisionStatus: { params: { id: 'DEC-1' }, body: { versionId: 2, observationId: 3, status: 'confirmed', expectedVersion: 4, epoch: 3 }, response: decisionDetail },
  links: { response: { links: [linkItem], epoch: 3 } },
  reviewLink: { params: { id: 5 }, body: { action: 'confirm', decisionVersionId: 2, threadObservationId: 3, prObservationId: 4, expectedVersion: 1, epoch: 3 }, response: { ...linkItem, state: 'confirmed', decided: { by: person, at: NOW }, allowedActions: actions('undo') } },
  createLink: { body: { decisionId: 'DEC-1', prNumber: 12, epoch: 3 }, response: { ...linkItem, origin: 'user', confidence: null, state: 'confirmed' } },
  reviewQueue: {
    query: { tab: 'needs_review', type: 'all' },
    response: {
      counts: { needs_review: counts, remind_later: { ...zero, all: 1, impact: 1 }, resolved: zero },
      items: [
        { type: 'impact', tab: 'needs_review', uncertain: false, header: header('queue.type.impact'), destination: { screen: 'catchup', taskId: 1, cardId: '12:cmp-sample' }, item: impactCard },
        { type: 'link', tab: 'needs_review', uncertain: true, header: header('queue.type.link'), destination: { screen: 'decisions', decisionId: 'DEC-1' }, item: linkItem },
        { type: 'decision', tab: 'needs_review', uncertain: true, header: { ...header('queue.type.decision'), prChip: null }, destination: { screen: 'decisions', decisionId: 'DEC-1' }, item: decisionListItem },
      ],
      epoch: 3,
    },
  },
  reviewItemAction: { params: { id: 21 }, body: { action: 'remind_later', assessmentId: 9, remindPreset: 'tomorrow_0900', timeZone: 'America/Los_Angeles', expectedVersion: 2, epoch: 3 }, response: impactCard },
  history: {
    query: {},
    response: { events: [{ id: 40, at: NOW, actor: person, entityType: 'review_item', entityId: '21', action: 'confirm', undoesEventId: null }, { id: 41, at: NOW, actor: null, entityType: 'decision', entityId: 'DEC-1', action: 'material_reread', undoesEventId: null }], epoch: 3 },
  },
  undo: { params: { type: 'review_item', id: '21' }, body: { expectedVersion: 3, epoch: 3 }, response: { undoneEventId: 40, entityType: 'review_item', entityId: '21', item: impactCard } },
  mappings: { response: { mappings: [mappingItem], epoch: 3 } },
  createMapping: { body: { name: 'SampleComponent', paths: ['src/Sample.tsx'], endpoints: [{ method: 'GET', pathTemplate: '/samples/{id}', responseIdentifiers: ['sample'] }], taskIds: [1], epoch: 3 }, response: { ...mappingItem, status: 'not_verified', statusLabel: label('mapping.not_verified'), verified: null } },
  updateMapping: { params: { id: 'cmp-sample' }, body: { name: 'SampleComponent', paths: ['src/Sample.tsx'], endpoints: [{ method: 'GET', pathTemplate: '/samples/{id}', responseIdentifiers: ['sample', 'useSample'] }], taskIds: [1], expectedVersion: 5, epoch: 3 }, response: mappingItem },
  verifyMapping: { params: { id: 'cmp-sample' }, body: { action: 'verify', expectedVersion: 5, epoch: 3 }, response: mappingItem },
  removeMapping: { params: { id: 'cmp-sample' }, body: { expectedVersion: 5, epoch: 3 }, response: { ...mappingItem, status: 'removed', statusLabel: label('mapping.removed'), allowedActions: actions('undo') } },
  adminLogin: { body: { adminCode: 'sample-admin-code' }, response: adminState },
  adminState: { response: adminState },
  adminReset: { body: { mode: 'fixture', variant: '5a', studyPersonaId: 'pat' }, response: { ...adminState, variant: '5a', studyPersonaId: 'pat', epoch: 4 } },
  adminMetrics: { response: { runs: [{ runId: RUN, kind: 'catchup', personaId: 'pat', taskId: 1, status: 'ready', startedAt: EARLIER, finishedAt: NOW, stageTimingsMs: { reading_sources: 420 }, llmCalls: 3, costUsd: 0.004 }] } },
  studyLog: {},
  studyEvent: { body: { event: 'expanded_full_evidence', subjectIds: ['assessment:9'], epoch: 3 } },
  health: { response: { ok: true, db: 'ok', mode: 'fixture', warnings: [] } },
};
