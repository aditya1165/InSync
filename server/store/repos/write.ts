// The write repository: INSERT, UPDATE and DELETE. Only commands/ uses it (INV-12); queries/ never
// imports this file (a command-layer test checks it). Column names are fixed in code, never taken from
// input. Every update of a row with a `version` column bumps it (optimistic concurrency, design §4).
import type { Db } from '../db.ts';
import type { EvidenceEntry, SavedView, ThreadRef } from '../rows.ts';
import { TABLE_CLASSES } from '../tableClasses.ts';

type Value = string | number | null;
/** Columns to write; an undefined value is left out. */
type Fields = Readonly<Record<string, Value | undefined>>;

/** Tables whose rows carry `version`. */
const VERSIONED = new Set(['component', 'decision', 'pr_link', 'review_item', 'catchup_state']);

export interface WriteRepo {
  setSetting(key: 'mode' | 'variant' | 'reset_epoch' | 'study_persona_id' | 'reset_at', value: string | null): void;

  insertComponent(row: { id: string; name: string; mappingVersion: number; at: string }): void;
  /** Update columns by name; bumps `version`. Returns the new version. */
  updateComponent(id: string, fields: Fields): number;
  replacePaths(componentId: string, paths: readonly string[]): void;
  replaceEndpoints(componentId: string, endpoints: ReadonlyArray<{ method: string; pathTemplate: string; responseIdentifiers: readonly string[] }>): void;
  replaceTaskLinks(componentId: string, taskIds: readonly number[]): void;

  insertObservation(row: {
    subjectKind: string;
    subjectId: string;
    observationNo: number;
    fingerprint: string;
    messageDigests: Readonly<Record<string, string>> | null;
    prState: string | null;
    prHeadSha?: string | null;
    baseRef: string | null;
    referencedThreads: readonly ThreadRef[] | null;
    observedAt: string;
    lastCheckedAt: string | null;
    deletedAt: string | null;
  }): number;
  updateObservation(id: number, fields: { last_checked_at?: string; last_failed_at?: string; deleted_at?: string | null }): void;

  insertDecision(row: { id: string; seq: number; channelId: string; rootTs: string; at: string }): void;
  updateDecision(id: string, fields: Fields): number;
  insertVersion(row: {
    decisionId: string;
    versionNo: number;
    summary: string;
    aiStatus: string;
    evidence: readonly EvidenceEntry[];
    sourceObservationId: number;
    promptVersion: string;
    at: string;
    createdBy: 'ai_reread' | 'person_reaffirm';
    createdByPersona: string | null;
    materialChangeFrom: number | null;
  }): number;

  insertLink(fields: Fields): number;
  updateLink(id: number, fields: Fields): number;
  deleteLink(id: number): void;

  insertAssessment(fields: Fields): number;
  updateAssessment(id: number, fields: Fields): void;

  insertReviewItem(fields: Fields): number;
  updateReviewItem(id: number, fields: Fields): number;

  insertCatchupState(row: { personaId: string; taskId: number; windowStart: string | null }): void;
  updateCatchupState(personaId: string, taskId: number, fields: Fields & { last_view_json?: never }): number;
  saveView(personaId: string, taskId: number, runId: string, view: SavedView): number;

  insertRun(fields: Fields): void;
  updateRun(id: string, fields: Fields): void;
  /** Reset: runs still running end as aborted (ops table; design §9 item 5). */
  abortRunningRuns(at: string): void;

  insertAudit(row: { at: string; actor: string; entityType: string; entityId: string; action: string; before: unknown; after: unknown; undoesEventId: number | null }): number;

  insertLedger(fields: Fields): number;
  updateLedger(id: number, fields: Fields): void;

  insertStudyEvent(row: { at: string; sessionId: string; personaId: string | null; event: string; subjectIds: readonly string[] }): void;

  /** Delete every row of every `app` table (INV-18); the caller holds the transaction. */
  clearAppTables(): void;
}

export function createWriteRepo(db: Db): WriteRepo {
  const insert = (table: string, fields: Fields): number => {
    const cols = Object.keys(fields).filter((c) => fields[c] !== undefined);
    const sql = `INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`;
    return Number(db.prepare(sql).run(...cols.map((c) => fields[c] ?? null)).lastInsertRowid);
  };

  const update = (table: string, where: Fields, fields: Fields): number => {
    const cols = Object.keys(fields).filter((c) => fields[c] !== undefined);
    const keys = Object.keys(where);
    // An explicit `version` (the seed loader starting rows at 1) replaces the bump.
    const bump = VERSIONED.has(table) && !cols.includes('version');
    const set = [...cols.map((c) => `${c} = ?`), ...(bump ? ['version = version + 1'] : [])];
    const sql = `UPDATE ${table} SET ${set.join(', ')} WHERE ${keys.map((k) => `${k} = ?`).join(' AND ')}`;
    const changes = db.prepare(sql).run(...cols.map((c) => fields[c] ?? null), ...keys.map((k) => where[k] ?? null)).changes;
    if (changes !== 1) throw new Error(`update ${table}: expected 1 row, changed ${changes}`);
    if (!VERSIONED.has(table)) return 0;
    return db.prepare(`SELECT version FROM ${table} WHERE ${keys.map((k) => `${k} = ?`).join(' AND ')}`).pluck().get(...keys.map((k) => where[k] ?? null)) as number;
  };

  return {
    setSetting(key, value) {
      if (value === null) db.prepare('DELETE FROM app_setting WHERE key = ?').run(key);
      else db.prepare('INSERT INTO app_setting (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value').run(key, value);
    },

    insertComponent: (r) => void insert('component', { id: r.id, name: r.name, mapping_version: r.mappingVersion, created_at: r.at, updated_at: r.at }),
    updateComponent: (id, fields) => update('component', { id }, fields),
    replacePaths(componentId, paths) {
      db.prepare('DELETE FROM component_path WHERE component_id = ?').run(componentId);
      for (const p of paths) insert('component_path', { component_id: componentId, path: p });
    },
    replaceEndpoints(componentId, endpoints) {
      db.prepare('DELETE FROM component_endpoint WHERE component_id = ?').run(componentId);
      for (const e of endpoints) {
        insert('component_endpoint', {
          component_id: componentId,
          method: e.method,
          path_template: e.pathTemplate,
          response_identifiers_json: JSON.stringify(e.responseIdentifiers),
        });
      }
    },
    replaceTaskLinks(componentId, taskIds) {
      db.prepare('DELETE FROM task_component WHERE component_id = ?').run(componentId);
      for (const t of taskIds) insert('task_component', { task_id: t, component_id: componentId });
    },

    insertObservation: (r) =>
      insert('source_observation', {
        subject_kind: r.subjectKind,
        subject_id: r.subjectId,
        observation_no: r.observationNo,
        fingerprint: r.fingerprint,
        pr_head_sha: r.prHeadSha ?? null,
        message_digests_json: r.messageDigests === null ? null : JSON.stringify(r.messageDigests),
        pr_state: r.prState,
        base_ref: r.baseRef,
        referenced_threads_json: r.referencedThreads === null ? null : JSON.stringify(r.referencedThreads),
        observed_at: r.observedAt,
        last_checked_at: r.lastCheckedAt,
        deleted_at: r.deletedAt,
      }),
    updateObservation: (id, fields) => void update('source_observation', { id }, fields as Fields),

    insertDecision: (r) => void insert('decision', { id: r.id, seq: r.seq, channel_id: r.channelId, root_ts: r.rootTs, created_at: r.at }),
    updateDecision: (id, fields) => update('decision', { id }, fields),
    insertVersion: (r) =>
      insert('decision_version', {
        decision_id: r.decisionId,
        version_no: r.versionNo,
        summary: r.summary,
        ai_status: r.aiStatus,
        evidence_json: JSON.stringify(r.evidence),
        source_observation_id: r.sourceObservationId,
        prompt_version: r.promptVersion,
        created_at: r.at,
        created_by: r.createdBy,
        created_by_persona: r.createdByPersona,
        material_change_from: r.materialChangeFrom,
      }),

    insertLink: (fields) => insert('pr_link', fields),
    updateLink: (id, fields) => update('pr_link', { id }, fields),
    deleteLink: (id) => void db.prepare('DELETE FROM pr_link WHERE id = ?').run(id),

    insertAssessment: (fields) => insert('assessment', fields),
    updateAssessment: (id, fields) => void update('assessment', { id }, fields),

    insertReviewItem: (fields) => insert('review_item', fields),
    updateReviewItem: (id, fields) => update('review_item', { id }, fields),

    insertCatchupState: (r) => void insert('catchup_state', { persona_id: r.personaId, task_id: r.taskId, window_start: r.windowStart }),
    updateCatchupState: (personaId, taskId, fields) => update('catchup_state', { persona_id: personaId, task_id: taskId }, fields),
    saveView: (personaId, taskId, runId, view) =>
      update('catchup_state', { persona_id: personaId, task_id: taskId }, { last_run_id: runId, last_view_json: JSON.stringify(view) }),

    insertRun: (fields) => void insert('catchup_run', fields),
    updateRun: (id, fields) => void update('catchup_run', { id }, fields),
    abortRunningRuns: (at) => void db.prepare("UPDATE catchup_run SET status = 'aborted', finished_at = ? WHERE status = 'running'").run(at),

    insertAudit: (r) =>
      insert('audit_event', {
        at: r.at,
        actor: r.actor,
        entity_type: r.entityType,
        entity_id: r.entityId,
        action: r.action,
        before_json: r.before === null || r.before === undefined ? null : JSON.stringify(r.before),
        after_json: r.after === null || r.after === undefined ? null : JSON.stringify(r.after),
        undoes_event_id: r.undoesEventId,
      }),

    insertLedger: (fields) => insert('llm_ledger', fields),
    updateLedger: (id, fields) => void update('llm_ledger', { id }, fields),

    insertStudyEvent: (r) =>
      void insert('study_event', { at: r.at, session_id: r.sessionId, persona_id: r.personaId, event: r.event, subject_ids_json: JSON.stringify(r.subjectIds) }),

    clearAppTables() {
      // Foreign keys are checked at commit (the caller's transaction), so the order doesn't matter.
      db.pragma('defer_foreign_keys = ON');
      for (const [table, cls] of Object.entries(TABLE_CLASSES)) if (cls === 'app') db.prepare(`DELETE FROM ${table}`).run();
    },
  };
}
