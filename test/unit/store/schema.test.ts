// The migration (design §4; PC §4.8; INV-06, INV-18, INV-21, R2-1).
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import * as E from '#shared/enums.ts';
import { migrate, openDatabase, type Db } from '../../../server/store/db.ts';
import { TABLE_CLASSES } from '../../../server/store/tableClasses.ts';

const DESIGN_TABLES = [
  'component',
  'component_path',
  'component_endpoint',
  'task_component',
  'decision',
  'decision_version',
  'pr_link',
  'source_observation',
  'assessment',
  'review_item',
  'catchup_state',
  'audit_event',
  'app_setting',
  'llm_ledger',
  'catchup_run',
  'study_event',
];
const OPS_TABLES = ['app_setting', 'llm_ledger', 'catchup_run', 'study_event'];

const tablesOf = (db: Db) =>
  (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").pluck().all() as string[]).sort();

const NOW = '2026-11-29T10:00:00.000Z';
const SHA = 'a'.repeat(40);
const DIGEST = 'b'.repeat(64);

function seedBase(db: Db) {
  db.prepare("INSERT INTO component (id, name, created_at, updated_at) VALUES ('cmp-a', 'Component A', ?, ?)").run(NOW, NOW);
  db.prepare(
    "INSERT INTO source_observation (id, subject_kind, subject_id, observation_no, fingerprint, observed_at) VALUES (1, 'slack_thread', 'C0TEST:1700000000.000100', 1, ?, ?)",
  ).run(DIGEST, NOW);
  db.prepare("INSERT INTO source_observation (id, subject_kind, subject_id, observation_no, fingerprint, pr_state, base_ref, observed_at) VALUES (2, 'pr', '7', 1, ?, 'open', 'main', ?)").run(DIGEST, NOW);
  db.prepare("INSERT INTO decision (id, seq, channel_id, root_ts, created_at) VALUES ('DEC-1', 1, 'C0TEST', '1700000000.000100', ?)").run(NOW);
  db.prepare(
    "INSERT INTO decision_version (id, decision_id, version_no, summary, ai_status, evidence_json, source_observation_id, prompt_version, created_at, created_by) VALUES (1, 'DEC-1', 1, 'summary', 'likely_agreed', '[]', 1, 'p1', ?, 'ai_reread')",
  ).run(NOW);
  db.prepare("UPDATE decision SET current_version_id = 1 WHERE id = 'DEC-1'").run();
  db.prepare(
    "INSERT INTO assessment (id, pr_number, component_id, fact_key, pr_head_sha, mapping_version, status, relevance_json, changed_elements_json, citations_json, source_observation_id, created_at, updated_at) VALUES (1, 7, 'cmp-a', ?, ?, 1, 'ready', '{}', '[]', '[]', 2, ?, ?)",
  ).run(DIGEST, SHA, NOW, NOW);
}

describe('migration 001_init', () => {
  let db: Db;
  beforeEach(() => {
    db = openDatabase(':memory:');
    migrate(db);
  });

  it('creates exactly the 16 tables of design §4', () => {
    expect(tablesOf(db)).toEqual([...DESIGN_TABLES].sort());
  });

  it('is idempotent: a second run applies nothing', () => {
    expect(migrate(db)).toEqual([]);
  });

  it('classes every table as app or ops, and nothing else (INV-18)', () => {
    expect(Object.keys(TABLE_CLASSES).sort()).toEqual(tablesOf(db));
    expect(Object.entries(TABLE_CLASSES).filter(([, c]) => c === 'ops').map(([t]) => t).sort()).toEqual([...OPS_TABLES].sort());
  });

  it('has no content columns: no message, diff or file text is stored (INV-06, NFR-PR-03)', () => {
    const contentLike = /^(text|body|content|patch|diff|excerpt|raw|message_text)$|_(text|body|content|patch|diff|excerpt)$/;
    for (const table of tablesOf(db)) {
      const columns = db.prepare(`SELECT name FROM pragma_table_info(?)`).pluck().all(table) as string[];
      for (const column of columns) expect(contentLike.test(column), `${table}.${column}`).toBe(false);
    }
  });

  it('constrains every state column to exactly the shared enum values', () => {
    const expected: Record<string, readonly string[]> = {
      'component.mapping_status': E.MAPPING_STATUSES,
      'component_endpoint.method': E.HTTP_METHODS,
      'decision.human_status': E.HUMAN_STATUSES,
      'decision_version.ai_status': E.AI_STATUSES,
      'decision_version.created_by': E.VERSION_CREATORS,
      'pr_link.state': E.LINK_STATES,
      'pr_link.origin': E.LINK_ORIGINS,
      'pr_link.confidence': E.LINK_CONFIDENCES,
      'pr_link.ai_confidence': E.LINK_CONFIDENCES,
      'source_observation.subject_kind': E.SUBJECT_KINDS,
      'source_observation.pr_state': E.PR_STATES,
      'assessment.status': E.ASSESSMENT_STATUSES,
      'review_item.state': E.REVIEW_ITEM_STATES,
      'review_item.outcome': E.REVIEW_OUTCOMES,
      'llm_ledger.purpose': E.LLM_TASKS,
      'llm_ledger.state': E.LEDGER_STATES,
      'catchup_run.kind': E.RUN_KINDS,
      'catchup_run.mode': E.APP_MODES,
      'catchup_run.variant': E.VARIANTS,
      'catchup_run.window_kind': E.WINDOW_KINDS,
      'catchup_run.status': E.RUN_STATUSES,
    };
    const found: Record<string, string[]> = {};
    for (const table of tablesOf(db)) {
      const sql = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?").pluck().get(table) as string;
      for (const m of sql.matchAll(/CHECK \((\w+) IN \(([^)]*)\)\)/g)) {
        found[`${table}.${m[1]}`] = [...m[2]!.matchAll(/'([^']*)'/g)].map((v) => v[1]!);
      }
    }
    for (const [column, values] of Object.entries(expected)) {
      expect(found[column]?.slice().sort(), column).toEqual([...values].sort());
    }
  });

  describe('unique keys reject duplicates', () => {
    beforeEach(() => seedBase(db));

    it('decision: one per (channel, thread root ts) (INV-21)', () => {
      expect(() =>
        db.prepare("INSERT INTO decision (id, seq, channel_id, root_ts, created_at) VALUES ('DEC-2', 2, 'C0TEST', '1700000000.000100', ?)").run(NOW),
      ).toThrow(/UNIQUE/);
    });

    it('decision_version: one per (decision, version_no)', () => {
      expect(() =>
        db
          .prepare(
            "INSERT INTO decision_version (decision_id, version_no, summary, ai_status, evidence_json, source_observation_id, prompt_version, created_at, created_by) VALUES ('DEC-1', 1, 's', 'proposal', '[]', 1, 'p1', ?, 'ai_reread')",
          )
          .run(NOW),
      ).toThrow(/UNIQUE/);
    });

    it('assessment: one per (PR, component, fact key)', () => {
      expect(() =>
        db
          .prepare(
            "INSERT INTO assessment (pr_number, component_id, fact_key, pr_head_sha, mapping_version, status, relevance_json, changed_elements_json, citations_json, source_observation_id, created_at, updated_at) VALUES (7, 'cmp-a', ?, ?, 1, 'ready', '{}', '[]', '[]', 2, ?, ?)",
          )
          .run(DIGEST, SHA, NOW, NOW),
      ).toThrow(/UNIQUE/);
    });

    it('review_item: one per (persona, PR, component)', () => {
      const insert = db.prepare("INSERT INTO review_item (persona_id, pr_number, component_id, current_assessment_id, state) VALUES ('alex', 7, 'cmp-a', 1, 'needs_review')");
      insert.run();
      expect(() => insert.run()).toThrow(/UNIQUE/);
    });

    it('source_observation: one per (subject, observation number)', () => {
      expect(() =>
        db
          .prepare("INSERT INTO source_observation (subject_kind, subject_id, observation_no, fingerprint, observed_at) VALUES ('slack_thread', 'C0TEST:1700000000.000100', 1, ?, ?)")
          .run(DIGEST, NOW),
      ).toThrow(/UNIQUE/);
    });

    it('pr_link: one per (decision, PR)', () => {
      const insert = db.prepare("INSERT INTO pr_link (decision_id, pr_number, state, origin, decision_version_id) VALUES ('DEC-1', 7, 'suggested', 'ai', 1)");
      insert.run();
      expect(() => insert.run()).toThrow(/UNIQUE/);
    });
  });

  describe('integrity', () => {
    beforeEach(() => seedBase(db));

    it('decision versions are immutable (R2-1)', () => {
      expect(() => db.prepare("UPDATE decision_version SET summary = 'changed' WHERE id = 1").run()).toThrow(/immutable/);
    });

    it('a human status needs the version it binds to (human_version_id)', () => {
      expect(() => db.prepare("UPDATE decision SET human_status = 'confirmed', human_by = 'priya', human_at = ? WHERE id = 'DEC-1'").run(NOW)).toThrow(/CHECK/);
      db.prepare("UPDATE decision SET human_status = 'confirmed', human_version_id = 1, human_by = 'priya', human_at = ? WHERE id = 'DEC-1'").run(NOW);
    });

    it('Superseded needs supersededBy, and only Superseded has it (SM-1, OV4-15)', () => {
      expect(() =>
        db.prepare("UPDATE decision SET human_status = 'superseded', human_version_id = 1, human_by = 'priya', human_at = ? WHERE id = 'DEC-1'").run(NOW),
      ).toThrow(/CHECK/);
    });

    it('a snoozed review item has a snooze time and a resolved one has an outcome', () => {
      expect(() => db.prepare("INSERT INTO review_item (persona_id, pr_number, component_id, current_assessment_id, state) VALUES ('alex', 7, 'cmp-a', 1, 'snoozed')").run()).toThrow(/CHECK/);
      expect(() => db.prepare("INSERT INTO review_item (persona_id, pr_number, component_id, current_assessment_id, state) VALUES ('sam', 7, 'cmp-a', 1, 'resolved')").run()).toThrow(/CHECK/);
    });

    it('enforces foreign keys', () => {
      expect(() => db.prepare("INSERT INTO component_path (component_id, path) VALUES ('missing', 'x.ts')").run()).toThrow(/FOREIGN KEY/);
    });
  });
});

describe('a file database', () => {
  const dir = mkdtempSync(join(tmpdir(), 'caac-schema-'));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it('applies the migration with WAL, foreign_keys and busy_timeout set (design §4)', () => {
    const db = openDatabase(join(dir, 'caac.db'));
    migrate(db);
    expect(tablesOf(db)).toHaveLength(16);
    expect(db.pragma('journal_mode', { simple: true })).toBe('wal');
    expect(db.pragma('foreign_keys', { simple: true })).toBe(1);
    expect(db.pragma('busy_timeout', { simple: true })).toBeGreaterThan(0);
    db.close();
  });
});
