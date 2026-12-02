// The read repository: SELECTs only. queries/ gets only this interface (design §3, R2-4); commands/
// uses it together with the write repository. Every method is a plain synchronous read.
import { createHash } from 'node:crypto';
import { canonicalJson } from '#shared/canonical.ts';
import type { AppMode, SubjectKind, Variant } from '#shared/enums.ts';
import type { Db } from '../db.ts';
import {
  toAssessment,
  toAudit,
  toCatchupState,
  toComponent,
  toDecision,
  toEndpoint,
  toLedger,
  toLink,
  toObservation,
  toReviewItem,
  toRun,
  toVersion,
  type AssessmentRow,
  type AuditRow,
  type CatchupStateRow,
  type ComponentRow,
  type DecisionRow,
  type EndpointRow,
  type LedgerRow,
  type LinkRow,
  type ObservationRow,
  type ReviewItemRow,
  type RunRow,
  type Settings,
  type VersionRow,
} from '../rows.ts';

export const SYSTEM = 'system';

/** Subject IDs as stored in source_observation (design §4). */
export const subjectIds = {
  thread: (channelId: string, rootTs: string) => `${channelId}:${rootTs}`,
  pr: (prNumber: number) => String(prNumber),
  component: (componentId: string) => componentId,
};

/** The digest of a task's component set (stands in for a task version, OV-7, K-7). */
export function componentSetDigestOf(componentIds: readonly string[]): string {
  return createHash('sha256').update(canonicalJson(['caac-component-set/1', [...componentIds].sort()]), 'utf8').digest('hex');
}

export interface ReadRepo {
  getSettings(): Settings;

  getComponent(id: string): ComponentRow | null;
  listComponents(): ComponentRow[];
  getPaths(componentId: string): string[];
  getEndpoints(componentId: string): EndpointRow[];
  getComponentTaskIds(componentId: string): number[];
  /** The task's linked components that aren't removed, by ID. */
  getTaskComponentIds(taskId: number): string[];
  componentSetDigest(taskId: number): string;

  getCurrentObservation(kind: SubjectKind, subjectId: string): ObservationRow | null;
  getObservation(id: number): ObservationRow | null;
  getObservationByNo(kind: SubjectKind, subjectId: string, observationNo: number): ObservationRow | null;

  getDecision(id: string): DecisionRow | null;
  getDecisionByThread(channelId: string, rootTs: string): DecisionRow | null;
  listDecisions(): DecisionRow[];
  maxDecisionSeq(): number;
  getVersion(id: number): VersionRow | null;
  listVersions(decisionId: string): VersionRow[];
  /** A version after `fromVersionId`, up to and including `toVersionId`, materially changed the reading. */
  hasMaterialChangeBetween(fromVersionId: number, toVersionId: number): boolean;

  getLink(id: number): LinkRow | null;
  getLinkByPair(decisionId: string, prNumber: number): LinkRow | null;
  listLinks(): LinkRow[];
  listLinksForDecision(decisionId: string): LinkRow[];
  listLinksForPr(prNumber: number): LinkRow[];
  /** The PR head last seen by a judgment or an assessment, whichever is newer; null if none. */
  latestHeadSha(prNumber: number): string | null;

  getAssessment(id: number): AssessmentRow | null;
  getAssessmentByKey(prNumber: number, componentId: string, factKey: string): AssessmentRow | null;
  listAssessmentsForPair(prNumber: number, componentId: string): AssessmentRow[];
  listAssessments(): AssessmentRow[];

  getReviewItem(id: number): ReviewItemRow | null;
  getReviewItemByKey(personaId: string, prNumber: number, componentId: string): ReviewItemRow | null;
  listReviewItems(personaId: string): ReviewItemRow[];

  getCatchupState(personaId: string, taskId: number): CatchupStateRow | null;
  listCatchupStates(personaId: string): CatchupStateRow[];
  getRun(id: string): RunRow | null;
  latestCatchup(personaId: string, taskId: number, epoch: number): RunRow | null;
  lastScan(epoch: number): RunRow | null;
  listRunMetrics(epoch: number): Array<RunRow & { llmCalls: number; costUsd: number }>;
  listStudyEvents(): Array<{ at: string; sessionId: string; personaId: string; event: string; subjectIds: string }>;
  /** Another catch-up for persona × task began after this run (admission order). */
  newerCatchupExists(run: RunRow): boolean;

  /** The newest audit row on an entity, any actor. */
  latestAudit(entityType: string, entityId: string): AuditRow | null;
  /** The newest human event on the entity that is not an undo and hasn't been undone (D10, V-21). */
  latestUndoableEvent(entityType: string, entityId: string): AuditRow | null;
  listAudit(filter: { entityType?: string; entityId?: string; actor?: string }): AuditRow[];
  countAudit(): number;

  spendForDay(day: string): { settledUsd: number; reservedUsd: number };
  getLedger(id: number): LedgerRow | null;
}

export function createReadRepo(db: Db): ReadRepo {
  const one = <T>(sql: string, map: (r: Record<string, unknown>) => T, ...params: unknown[]): T | null => {
    const row = db.prepare(sql).get(...params) as Record<string, unknown> | undefined;
    return row ? map(row) : null;
  };
  const many = <T>(sql: string, map: (r: Record<string, unknown>) => T, ...params: unknown[]): T[] =>
    (db.prepare(sql).all(...params) as Record<string, unknown>[]).map(map);

  const repo: ReadRepo = {
    getSettings() {
      const rows = db.prepare('SELECT key, value FROM app_setting').all() as Array<{ key: string; value: string }>;
      const get = (k: string) => rows.find((r) => r.key === k)?.value ?? null;
      return {
        mode: (get('mode') ?? 'fixture') as AppMode,
        variant: (get('variant') ?? 'none') as Variant,
        epoch: Number(get('reset_epoch') ?? 0),
        studyPersonaId: get('study_persona_id'),
      };
    },

    getComponent: (id) => one('SELECT * FROM component WHERE id = ?', toComponent, id),
    listComponents: () => many('SELECT * FROM component ORDER BY id', toComponent),
    getPaths: (componentId) => db.prepare('SELECT path FROM component_path WHERE component_id = ? ORDER BY path').pluck().all(componentId) as string[],
    getEndpoints: (componentId) =>
      many('SELECT * FROM component_endpoint WHERE component_id = ? ORDER BY path_template, method', toEndpoint, componentId),
    getComponentTaskIds: (componentId) =>
      db.prepare('SELECT task_id FROM task_component WHERE component_id = ? ORDER BY task_id').pluck().all(componentId) as number[],
    getTaskComponentIds: (taskId) =>
      db
        .prepare('SELECT c.id FROM task_component t JOIN component c ON c.id = t.component_id WHERE t.task_id = ? AND c.removed_at IS NULL ORDER BY c.id')
        .pluck()
        .all(taskId) as string[],
    componentSetDigest: (taskId) => componentSetDigestOf(repo.getTaskComponentIds(taskId)),

    getCurrentObservation: (kind, subjectId) =>
      one(
        'SELECT * FROM source_observation WHERE subject_kind = ? AND subject_id = ? ORDER BY observation_no DESC LIMIT 1',
        toObservation,
        kind,
        subjectId,
      ),
    getObservation: (id) => one('SELECT * FROM source_observation WHERE id = ?', toObservation, id),
    getObservationByNo: (kind, subjectId, no) =>
      one('SELECT * FROM source_observation WHERE subject_kind = ? AND subject_id = ? AND observation_no = ?', toObservation, kind, subjectId, no),

    getDecision: (id) => one('SELECT * FROM decision WHERE id = ?', toDecision, id),
    getDecisionByThread: (channelId, rootTs) => one('SELECT * FROM decision WHERE channel_id = ? AND root_ts = ?', toDecision, channelId, rootTs),
    listDecisions: () => many('SELECT * FROM decision ORDER BY seq', toDecision),
    maxDecisionSeq: () => (db.prepare('SELECT COALESCE(MAX(seq), 0) FROM decision').pluck().get() as number) ?? 0,
    getVersion: (id) => one('SELECT * FROM decision_version WHERE id = ?', toVersion, id),
    listVersions: (decisionId) => many('SELECT * FROM decision_version WHERE decision_id = ? ORDER BY version_no', toVersion, decisionId),
    hasMaterialChangeBetween(fromVersionId, toVersionId) {
      if (fromVersionId === toVersionId) return false;
      const from = repo.getVersion(fromVersionId);
      const to = repo.getVersion(toVersionId);
      if (!from || !to || from.decisionId !== to.decisionId || to.versionNo <= from.versionNo) return false;
      const n = db
        .prepare(
          'SELECT COUNT(*) FROM decision_version WHERE decision_id = ? AND version_no > ? AND version_no <= ? AND material_change_from IS NOT NULL',
        )
        .pluck()
        .get(from.decisionId, from.versionNo, to.versionNo) as number;
      return n > 0;
    },

    getLink: (id) => one('SELECT * FROM pr_link WHERE id = ?', toLink, id),
    getLinkByPair: (decisionId, prNumber) => one('SELECT * FROM pr_link WHERE decision_id = ? AND pr_number = ?', toLink, decisionId, prNumber),
    listLinks: () => many('SELECT * FROM pr_link ORDER BY id', toLink),
    listLinksForDecision: (decisionId) => many('SELECT * FROM pr_link WHERE decision_id = ? ORDER BY id', toLink, decisionId),
    listLinksForPr: (prNumber) => many('SELECT * FROM pr_link WHERE pr_number = ? ORDER BY id', toLink, prNumber),
    latestHeadSha(prNumber) {
      const observed = repo.getCurrentObservation('pr', subjectIds.pr(prNumber))?.prHeadSha;
      if (observed) return observed;
      const row = db
        .prepare(
          `SELECT sha FROM (
             SELECT observed_head_sha AS sha, judged_at AS at, 1 AS src, id FROM pr_link WHERE pr_number = ? AND observed_head_sha IS NOT NULL AND judged_at IS NOT NULL
             UNION ALL
             SELECT pr_head_sha AS sha, updated_at AS at, 0 AS src, id FROM assessment WHERE pr_number = ?
           ) ORDER BY at DESC, src DESC, id DESC LIMIT 1`,
        )
        .pluck()
        .get(prNumber, prNumber) as string | undefined;
      return row ?? null;
    },

    getAssessment: (id) => one('SELECT * FROM assessment WHERE id = ?', toAssessment, id),
    getAssessmentByKey: (prNumber, componentId, factKey) =>
      one('SELECT * FROM assessment WHERE pr_number = ? AND component_id = ? AND fact_key = ?', toAssessment, prNumber, componentId, factKey),
    listAssessmentsForPair: (prNumber, componentId) =>
      many('SELECT * FROM assessment WHERE pr_number = ? AND component_id = ? ORDER BY id', toAssessment, prNumber, componentId),
    listAssessments: () => many('SELECT * FROM assessment ORDER BY id', toAssessment),

    getReviewItem: (id) => one('SELECT * FROM review_item WHERE id = ?', toReviewItem, id),
    getReviewItemByKey: (personaId, prNumber, componentId) =>
      one('SELECT * FROM review_item WHERE persona_id = ? AND pr_number = ? AND component_id = ?', toReviewItem, personaId, prNumber, componentId),
    listReviewItems: (personaId) => many('SELECT * FROM review_item WHERE persona_id = ? ORDER BY id', toReviewItem, personaId),

    getCatchupState: (personaId, taskId) => one('SELECT * FROM catchup_state WHERE persona_id = ? AND task_id = ?', toCatchupState, personaId, taskId),
    listCatchupStates: (personaId) => many('SELECT * FROM catchup_state WHERE persona_id = ? ORDER BY task_id', toCatchupState, personaId),
    getRun: (id) => one('SELECT rowid AS seq, * FROM catchup_run WHERE id = ?', toRun, id),
    latestCatchup: (personaId, taskId, epoch) => one("SELECT rowid AS seq, * FROM catchup_run WHERE persona_id = ? AND task_id = ? AND epoch = ? AND kind = 'catchup' ORDER BY rowid DESC LIMIT 1", toRun, personaId, taskId, epoch),
    lastScan: (epoch) => one("SELECT rowid AS seq, * FROM catchup_run WHERE epoch = ? AND kind = 'scan' AND status IN ('ready', 'partial') ORDER BY rowid DESC LIMIT 1", toRun, epoch),
    listRunMetrics: (epoch) => many(
      `SELECT r.rowid AS seq, r.*, COUNT(l.id) AS llm_calls,
        COALESCE(SUM(CASE WHEN l.state = 'settled' THEN l.actual_cost ELSE l.reserved_max_cost END), 0) AS cost_usd
       FROM catchup_run r LEFT JOIN llm_ledger l ON l.run_id = r.id WHERE r.epoch = ? GROUP BY r.id ORDER BY r.rowid DESC`,
      (r) => ({ ...toRun(r), llmCalls: Number(r.llm_calls), costUsd: Number(r.cost_usd) }), epoch,
    ),
    listStudyEvents: () => many('SELECT at, session_id, persona_id, event, subject_ids_json FROM study_event ORDER BY id', (r) => ({
      at: String(r.at), sessionId: String(r.session_id), personaId: String(r.persona_id), event: String(r.event), subjectIds: String(r.subject_ids_json),
    })),
    newerCatchupExists(run) {
      const n = db
        .prepare(
          `SELECT COUNT(*) FROM catchup_run WHERE kind = 'catchup' AND persona_id = ? AND task_id IS ? AND epoch = ? AND id <> ?
             AND (started_at > ? OR (started_at = ? AND rowid > ?))`,
        )
        .pluck()
        .get(run.personaId, run.taskId, run.epoch, run.id, run.startedAt, run.startedAt, run.seq) as number;
      return n > 0;
    },

    latestAudit: (entityType, entityId) =>
      one('SELECT * FROM audit_event WHERE entity_type = ? AND entity_id = ? ORDER BY id DESC LIMIT 1', toAudit, entityType, entityId),
    latestUndoableEvent: (entityType, entityId) =>
      one(
        `SELECT * FROM audit_event e
          WHERE e.entity_type = ? AND e.entity_id = ? AND e.actor <> '${SYSTEM}' AND e.undoes_event_id IS NULL
            AND NOT EXISTS (SELECT 1 FROM audit_event u WHERE u.undoes_event_id = e.id)
          ORDER BY e.id DESC LIMIT 1`,
        toAudit,
        entityType,
        entityId,
      ),
    listAudit(filter) {
      const conditions: Array<[string, string | undefined]> = [
        ['entity_type = ?', filter.entityType],
        ['entity_id = ?', filter.entityId],
        ['actor = ?', filter.actor],
      ];
      const used = conditions.filter(([, value]) => value !== undefined);
      const where = used.map(([sql]) => sql);
      const params = used.map(([, value]) => value);
      return many(`SELECT * FROM audit_event ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY id`, toAudit, ...params);
    },
    countAudit: () => db.prepare('SELECT COUNT(*) FROM audit_event').pluck().get() as number,

    getLedger: (id) => one('SELECT * FROM llm_ledger WHERE id = ?', toLedger, id),
    spendForDay(day) {
      const row = db
        .prepare(
          `SELECT COALESCE(SUM(CASE WHEN state = 'settled' THEN actual_cost ELSE 0 END), 0) AS settled,
                  COALESCE(SUM(CASE WHEN state IN ('reserved', 'ambiguous') THEN reserved_max_cost ELSE 0 END), 0) AS reserved
             FROM llm_ledger WHERE day = ?`,
        )
        .get(day) as { settled: number; reserved: number };
      return { settledUsd: row.settled, reservedUsd: row.reserved };
    },
  };
  return repo;
}
