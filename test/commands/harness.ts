// Command-layer test harness (plan §2.1 "Command" layer): the real commands and queries on in-memory
// SQLite, a settable clock and a synthetic environment. Synthetic IDs only (no runbook data).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { limitsConfigSchema, rosterConfigSchema, sourcesConfigSchema, type LimitsConfig } from '#shared/config.ts';
import type { Baseline } from '#shared/baseline.ts';
import type { AppMode, SubjectKind } from '#shared/enums.ts';
import { vi } from 'vitest';
import { createAdminCommands, createHumanCommands, type HumanContext } from '../../server/commands/human-api.ts';
import {
  createPipelineCommands,
  type AssessmentSuggestion,
  type DecisionReading,
  type LinkJudgment,
  type ObservationOutcome,
  type SuggestionBatch,
} from '../../server/commands/pipeline-api.ts';
import type { CommandResult } from '../../server/commands/result.ts';
import { createSpendCommands } from '../../server/commands/spend-api.ts';
import { createQueries } from '../../server/queries/api.ts';
import { openStore, type Store } from '../../server/store/db.ts';
import type { DisplayPort, StoreEnv } from '../../server/store/env.ts';

const root = join(import.meta.dirname, '../..');
const config = (name: string) => JSON.parse(readFileSync(join(root, 'config', name), 'utf8')) as unknown;

export const T0 = '2026-11-30T09:00:00.000Z';
export const CH = 'C0TEST0001';
export const ROOT = '1764490000.000100';
export const REPLY = '1764490100.000200';
export const REPLY2 = '1764490200.000300';
export const SHA1 = 'a'.repeat(40);
export const SHA2 = 'b'.repeat(40);
export const SHA3 = 'c'.repeat(40);
export const D = (n: number) => String(n).padStart(64, '0');
export const RUN = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

export class FakeClock {
  current: string;
  constructor(start = T0) {
    this.current = start;
  }
  now = (): string => this.current;
  set(iso: string): void {
    this.current = iso;
  }
  advance(minutes: number): string {
    this.current = new Date(Date.parse(this.current) + minutes * 60_000).toISOString();
    return this.current;
  }
}

export const emptyBaseline = (mode: AppMode = 'fixture'): Baseline => ({ mode, components: [], taskComponents: [], observations: [], decisions: [] });

export function makeEnv(overrides: { limits?: (l: LimitsConfig) => LimitsConfig; baseline?: (mode: AppMode) => unknown } = {}) {
  const limits = limitsConfigSchema.parse(config('limits.json'));
  // A long TTL by default, so a test's clock steps never expire evidence by accident.
  const withTtl: LimitsConfig = { ...limits, evidence: { ttlMinutes: 60 * 24 * 365 } };
  const prs = new Map<number, { title: string; authorLogin: string; updatedAt: string; headSha: string }>();
  const authors = new Map<string, Record<string, string>>();
  const display: DisplayPort = {
    pr: (n) => prs.get(n) ?? null,
    threadAuthors: (c, ts) => authors.get(`${c}:${ts}`) ?? null,
    slackThreadUrl: (c, ts) => `https://test-workspace.slack.com/archives/${c}/p${ts.replace('.', '')}`,
    prUrl: (n) => `https://github.com/test-owner/test-repo/pull/${n}`,
  };
  const onReset = vi.fn<(epoch: number) => void>();
  const env: StoreEnv = {
    limits: overrides.limits ? overrides.limits(withTtl) : withTtl,
    roster: rosterConfigSchema.parse(config('roster.json')),
    sources: sourcesConfigSchema.parse(config('sources.json')),
    display,
    loadBaseline: overrides.baseline ?? ((mode) => emptyBaseline(mode)),
    onReset,
  };
  return { env, prs, authors, onReset };
}

/** A link judgment as tests write it: what the judge read defaults to the current version and observations. */
export type LooseJudgment = Omit<LinkJudgment, 'decisionVersionId' | 'threadObservationNo' | 'prObservationNo' | 'outcome'> &
  Partial<Pick<LinkJudgment, 'decisionVersionId' | 'threadObservationNo' | 'prObservationNo'>> & {
    outcome: Extract<LinkJudgment['outcome'], { kind: 'no_suggestion' }> | (Omit<Extract<LinkJudgment['outcome'], { kind: 'scored' }>, 'agreement' | 'signalsDisagree'> & Partial<Extract<LinkJudgment['outcome'], { kind: 'scored' }>>);
  };

export type Harness = ReturnType<typeof harness>;

export function harness(opts: Parameters<typeof makeEnv>[0] = {}) {
  const clock = new FakeClock();
  const made = makeEnv(opts);
  const store: Store = openStore(':memory:', made.env);
  const human = createHumanCommands(store, clock);
  const admin = createAdminCommands(store, clock);
  const pipeline = createPipelineCommands(store, clock);
  const spend = createSpendCommands(store, clock);
  const queries = createQueries(store, clock);
  const db = store.db;

  const epoch = () => (db.prepare("SELECT value FROM app_setting WHERE key = 'reset_epoch'").pluck().get() as string | undefined) ?? '0';
  const ctx = (personaId: string): HumanContext => ({ personaId, epoch: Number(epoch()) });
  const count = (table: string, where = '1 = 1', ...params: unknown[]) => db.prepare(`SELECT COUNT(*) FROM ${table} WHERE ${where}`).pluck().get(...params) as number;
  const row = <T = Record<string, unknown>>(sql: string, ...params: unknown[]) => db.prepare(sql).get(...params) as T;
  const rows = <T = Record<string, unknown>>(sql: string, ...params: unknown[]) => db.prepare(sql).all(...params) as T[];
  const currentNo = (kind: SubjectKind, id: string) =>
    (db.prepare('SELECT MAX(observation_no) FROM source_observation WHERE subject_kind = ? AND subject_id = ?').pluck().get(kind, id) as number | null) ?? null;

  /** installObservation with the expected number read now, as a fetch that just began would. */
  function observe(kind: SubjectKind, id: string, fingerprint: string, extra: Omit<Extract<ObservationOutcome, { kind: 'observed' }>, 'kind' | 'fingerprint' | 'expectedObservationNo'> = {}) {
    return ok(pipeline.installObservation({ subject: { kind, id }, epoch: Number(epoch()), outcome: { kind: 'observed', fingerprint, expectedObservationNo: currentNo(kind, id), ...extra } }));
  }
  const threadId = (rootTs = ROOT, channel = CH) => `${channel}:${rootTs}`;
  const observeThread = (digests: Record<string, string>, fingerprint = `fp-${JSON.stringify(digests)}`, rootTs = ROOT) =>
    observe('slack_thread', threadId(rootTs), fingerprint, { messageDigests: digests });
  const observePr = (n: number, fingerprint: string, extra: { prState?: 'open' | 'draft' | 'merged' | 'closed'; baseRef?: string; referencedThreads?: { channelId: string; rootTs: string }[] } = {}) =>
    observe('pr', String(n), fingerprint, { prState: extra.prState ?? 'open', baseRef: extra.baseRef ?? 'main', referencedThreads: extra.referencedThreads ?? [] });
  const observeComponent = (id: string, fingerprint = `fp-${id}`) => observe('component', id, fingerprint);

  /** A mapping created by `personaId`, with the given component ID as its name (so the slug equals it). */
  function mapping(id: string, taskIds: number[], personaId = 'alex', identifiers = ['data']) {
    return ok(
      human.createMapping(ctx(personaId), {
        name: id,
        paths: [`src/${id}.ts`],
        endpoints: [{ method: 'GET', pathTemplate: `/things/${id}/{id}`, responseIdentifiers: identifiers }],
        taskIds,
      }),
    );
  }

  /** The captured state of a batch: the current observation numbers of the given subjects, the mapping versions and digest of the task. */
  function captured(subjects: Array<{ kind: SubjectKind; id: string }>, taskId: number | null) {
    const comps = taskId === null ? [] : (rows<{ id: string; mapping_version: number }>('SELECT c.id, c.mapping_version FROM task_component t JOIN component c ON c.id = t.component_id WHERE t.task_id = ? AND c.removed_at IS NULL', taskId));
    return {
      observations: subjects.map((s) => ({ subject: s, observationNo: currentNo(s.kind, s.id)! })),
      mappingVersions: Object.fromEntries(comps.map((c) => [c.id, c.mapping_version])),
      componentSetDigest: taskId === null ? null : queries.getTaskContext(taskId).componentSetDigest,
    };
  }

  function judgments(list: readonly LooseJudgment[]): LinkJudgment[] {
    return list.map((j) => ({
      ...j,
      decisionVersionId:
        j.decisionVersionId ?? row<{ current_version_id: number }>('SELECT current_version_id FROM decision WHERE channel_id = ? AND root_ts = ?', j.channelId, j.rootTs).current_version_id,
      threadObservationNo: j.threadObservationNo ?? currentNo('slack_thread', `${j.channelId}:${j.rootTs}`) ?? 1,
      prObservationNo: j.prObservationNo ?? currentNo('pr', String(j.prNumber)) ?? 1,
      outcome: j.outcome.kind === 'scored' ? { agreement: 'related' as const, signalsDisagree: false, ...j.outcome } : j.outcome,
    }));
  }

  function submit(parts: {
    personaId?: string;
    taskId?: number | null;
    assessments?: AssessmentSuggestion[];
    decisionReadings?: DecisionReading[];
    linkJudgments?: LooseJudgment[];
    mappingsOutdated?: SuggestionBatch['mappingsOutdated'];
    captured?: SuggestionBatch['captured'];
    runId?: string;
    epoch?: number;
  }) {
    const taskId = parts.taskId === undefined ? null : parts.taskId;
    const subjects = [
      ...(parts.assessments ?? []).flatMap((a) => [{ kind: 'pr' as const, id: String(a.prNumber) }]),
      ...(parts.decisionReadings ?? []).map((r) => ({ kind: 'slack_thread' as const, id: `${r.channelId}:${r.rootTs}` })),
    ];
    return pipeline.submitSuggestions({
      actor: 'system',
      epoch: parts.epoch ?? Number(epoch()),
      batch: {
        runId: parts.runId ?? RUN(1),
        personaId: parts.personaId ?? 'alex',
        taskId,
        captured: parts.captured ?? captured(subjects, taskId),
        assessments: parts.assessments ?? [],
        decisionReadings: parts.decisionReadings ?? [],
        linkJudgments: judgments(parts.linkJudgments ?? []),
        mappingsOutdated: parts.mappingsOutdated ?? [],
      },
    });
  }

  const reading = (over: Partial<DecisionReading> = {}): DecisionReading => ({
    channelId: CH,
    rootTs: ROOT,
    summary: 'Adopt the new field',
    aiStatus: 'likely_agreed',
    evidence: [
      { ts: ROOT, role: 'proposal', digest: D(1) },
      { ts: REPLY, role: 'agreement', digest: D(2) },
    ],
    threadObservationNo: currentNo('slack_thread', threadId(over.rootTs ?? ROOT, over.channelId ?? CH)) ?? 1,
    promptVersion: 'p1',
    ...over,
  });

  const assessment = (over: Partial<AssessmentSuggestion> & { prNumber: number; componentId: string }): AssessmentSuggestion => ({
    factKey: D(100 + over.prNumber),
    prHeadSha: SHA1,
    mappingVersion: (db.prepare('SELECT mapping_version FROM component WHERE id = ?').pluck().get(over.componentId) as number | undefined) ?? 1,
    status: 'ready',
    relevance: { label: 'high', signals: ['contract_change'] },
    changedElements: [{ kind: 'removed_field', old: 'oldField', new: null, possibleRename: false, ref: { kind: 'contract_op', sha: SHA1, method: 'GET', path: '/things/{id}' } }],
    citations: [
      {
        field: 'oldField',
        receiver: 'data',
        path: `src/${over.componentId}.ts`,
        startLine: 3,
        endLine: 3,
        componentSha: SHA1,
        blobSha: SHA2,
        digest: D(50),
        ref: { kind: 'file_lines', path: `src/${over.componentId}.ts`, sha: SHA1, start: 3, end: 3 },
      },
    ],
    uncertainReasons: [],
    uncertainReads: [],
    explanation: 'The response no longer carries the field the component reads.',
    nextActions: ['check_response_fields'],
    promptVersion: 'p1',
    model: 'fixture-model-1',
    prObservationNo: currentNo('pr', String(over.prNumber)) ?? 1,
    ...over,
  });

  /** A decision on the default thread, read from a fresh observation: returns its ID and version IDs. */
  function decision(over: Partial<DecisionReading> = {}, digests: Record<string, string> = { [ROOT]: D(1), [REPLY]: D(2) }) {
    observeThread(digests, undefined, over.rootTs ?? ROOT);
    ok(submit({ decisionReadings: [reading(over)] }));
    const d = row<{ id: string; current_version_id: number; version: number }>('SELECT id, current_version_id, version FROM decision WHERE channel_id = ? AND root_ts = ?', over.channelId ?? CH, over.rootTs ?? ROOT);
    return d;
  }

  return {
    clock,
    store,
    db,
    env: made.env,
    prs: made.prs,
    authors: made.authors,
    onReset: made.onReset,
    human,
    admin,
    pipeline,
    spend,
    queries,
    ctx,
    epoch: () => Number(epoch()),
    count,
    row,
    rows,
    currentNo,
    observe,
    observeThread,
    observePr,
    observeComponent,
    threadId,
    mapping,
    captured,
    submit,
    reading,
    assessment,
    decision,
  };
}

/** Unwrap a successful CommandResult, or fail the test with the failure. */
export function ok<T>(result: CommandResult<T>): T {
  if (!result.ok) throw new Error(`expected ok, got ${result.code}: ${result.message}`);
  return result.value;
}

/** Assert a failure code. */
export function failure<T>(result: CommandResult<T>): Extract<CommandResult<T>, { ok: false }> {
  if (result.ok) throw new Error(`expected a failure, got ok: ${JSON.stringify(result.value)}`);
  return result;
}
