-- 001_init: the 16 tables of design §4. Written only by commands/, read by queries/ (INV-12).
-- Timestamps are ISO-8601 UTC text. Every mutable row carries `version` (optimistic concurrency).
-- No column holds message, diff or file text (NFR-PR-03, INV-06): evidence is IDs and digests only.
-- Enum CHECK lists mirror shared/enums.ts; test/unit/store/schema.test.ts compares them.

-- ── app tables (cleared by reset) ───────────────────────────────────────────────────────────────

-- A mapping is a component plus its paths, endpoints and task links (FR-DM-01…03).
CREATE TABLE component (
  id               TEXT PRIMARY KEY,
  name             TEXT NOT NULL,
  version          INTEGER NOT NULL DEFAULT 1,
  -- Bumped only by a material edit (path, endpoint, response identifier); in the fact key (V1-B).
  mapping_version  INTEGER NOT NULL DEFAULT 1,
  mapping_status   TEXT NOT NULL DEFAULT 'not_verified' CHECK (mapping_status IN ('not_verified', 'verified')),
  -- Set on positive evidence only ("path missing at head"); "could not inspect" changes nothing (V-25).
  outdated_reason  TEXT,
  verified_by      TEXT,
  verified_at      TEXT,
  -- Verification counts only while verified_version = mapping_version and not outdated (R2-16, K-2).
  verified_version INTEGER,
  removed_at       TEXT,
  created_at       TEXT NOT NULL,
  updated_at       TEXT NOT NULL,
  CHECK ((mapping_status = 'verified') = (verified_version IS NOT NULL AND verified_by IS NOT NULL AND verified_at IS NOT NULL))
);

CREATE TABLE component_path (
  component_id TEXT NOT NULL REFERENCES component (id) ON DELETE CASCADE,
  path         TEXT NOT NULL,
  PRIMARY KEY (component_id, path)
);

CREATE TABLE component_endpoint (
  component_id              TEXT NOT NULL REFERENCES component (id) ON DELETE CASCADE,
  method                    TEXT NOT NULL CHECK (method IN ('GET', 'POST', 'PUT', 'PATCH', 'DELETE')),
  path_template             TEXT NOT NULL,
  -- Variable/hook names a response is read through (UD-13, D20); a JSON array of identifiers.
  response_identifiers_json TEXT NOT NULL,
  PRIMARY KEY (component_id, method, path_template)
);

-- task_id is the GitHub issue number; tasks themselves aren't stored (design §4).
CREATE TABLE task_component (
  task_id      INTEGER NOT NULL,
  component_id TEXT NOT NULL REFERENCES component (id) ON DELETE CASCADE,
  PRIMARY KEY (task_id, component_id)
);

-- A fetched subject's content fingerprint, installed by compare-and-swap (R2-3, OV-1, OV4-11).
-- The current observation of a subject is its highest observation_no.
CREATE TABLE source_observation (
  id                      INTEGER PRIMARY KEY,
  subject_kind            TEXT NOT NULL CHECK (subject_kind IN ('slack_thread', 'pr', 'component')),
  subject_id              TEXT NOT NULL,
  observation_no          INTEGER NOT NULL CHECK (observation_no > 0),
  fingerprint             TEXT NOT NULL,
  -- Slack threads: message ts → SHA-256 digest, never text (OV5-4).
  message_digests_json    TEXT,
  -- PRs: state and base branch for read-time classification (OV5-10); referenced thread IDs (X-5).
  pr_state                TEXT CHECK (pr_state IN ('open', 'draft', 'merged', 'closed')),
  base_ref                TEXT,
  referenced_threads_json TEXT,
  observed_at             TEXT NOT NULL,
  -- Fetch outcomes per subject (W2): availability is derived from these by rules/availability.
  last_checked_at         TEXT,
  last_failed_at          TEXT,
  -- A thread- or message-level Slack "not found": positive evidence of deletion (X7, X9).
  deleted_at              TEXT,
  UNIQUE (subject_kind, subject_id, observation_no),
  CHECK ((subject_kind = 'pr') OR (pr_state IS NULL AND base_ref IS NULL AND referenced_threads_json IS NULL)),
  CHECK ((subject_kind = 'slack_thread') OR (message_digests_json IS NULL AND deleted_at IS NULL))
);

-- One decision per thread: identity is (channel, thread root ts) (D8, INV-21). Human state points at
-- an exact, immutable version (R2-1, V-15).
CREATE TABLE decision (
  id                 TEXT PRIMARY KEY CHECK (id GLOB 'DEC-[1-9]*'),
  seq                INTEGER NOT NULL UNIQUE CHECK (seq > 0),
  channel_id         TEXT NOT NULL,
  root_ts            TEXT NOT NULL,
  -- The latest AI reading.
  current_version_id INTEGER REFERENCES decision_version (id) DEFERRABLE INITIALLY DEFERRED,
  -- The version any human status applies to: Confirmed, Unresolved, Not a decision or Superseded.
  human_version_id   INTEGER REFERENCES decision_version (id) DEFERRABLE INITIALLY DEFERRED,
  human_status       TEXT CHECK (human_status IN ('confirmed', 'unresolved', 'not_a_decision', 'superseded')),
  human_by           TEXT,
  human_at           TEXT,
  superseded_by      TEXT REFERENCES decision (id) DEFERRABLE INITIALLY DEFERRED,
  version            INTEGER NOT NULL DEFAULT 1,
  created_at         TEXT NOT NULL,
  UNIQUE (channel_id, root_ts),
  CHECK ((human_status IS NULL) = (human_version_id IS NULL)),
  CHECK ((human_status IS NULL) = (human_by IS NULL) AND (human_status IS NULL) = (human_at IS NULL)),
  CHECK ((human_status IS 'superseded') = (superseded_by IS NOT NULL))
);

-- Immutable (R2-1): a new reading or a person's re-confirm is a new row. Evidence is message IDs,
-- roles and digests, never text (C5, NFR-PR-03).
CREATE TABLE decision_version (
  id                    INTEGER PRIMARY KEY,
  decision_id           TEXT NOT NULL REFERENCES decision (id) DEFERRABLE INITIALLY DEFERRED,
  version_no            INTEGER NOT NULL CHECK (version_no > 0),
  summary               TEXT NOT NULL,
  ai_status             TEXT NOT NULL CHECK (ai_status IN ('proposal', 'unresolved', 'likely_agreed', 'not_a_decision')),
  evidence_json         TEXT NOT NULL,
  source_observation_id INTEGER NOT NULL REFERENCES source_observation (id),
  prompt_version        TEXT NOT NULL,
  created_at            TEXT NOT NULL,
  created_by            TEXT NOT NULL CHECK (created_by IN ('ai_reread', 'person_reaffirm')),
  -- The persona who re-confirmed or reaffirmed, for a person_reaffirm version (V3, OV-4, UD-28).
  created_by_persona    TEXT,
  -- The version this one materially changes; NULL for the first and for non-material re-confirms.
  material_change_from  INTEGER REFERENCES decision_version (id),
  UNIQUE (decision_id, version_no),
  CHECK ((created_by = 'person_reaffirm') = (created_by_persona IS NOT NULL))
);

CREATE TRIGGER decision_version_immutable
BEFORE UPDATE ON decision_version
BEGIN
  SELECT RAISE(ABORT, 'decision_version rows are immutable (R2-1)');
END;

-- SM-2. Shared score from pair-wide signals only (R2-15). ai_* hold the AI's latest judgment of a
-- decided pair and never change `state` (W-3, OV6-5). not_suggested rows are hidden (K3).
CREATE TABLE pr_link (
  id                     INTEGER PRIMARY KEY,
  decision_id            TEXT NOT NULL REFERENCES decision (id),
  pr_number              INTEGER NOT NULL CHECK (pr_number > 0),
  state                  TEXT NOT NULL CHECK (state IN ('suggested', 'confirmed', 'rejected', 'stale', 'not_suggested')),
  origin                 TEXT NOT NULL CHECK (origin IN ('ai', 'user')),
  -- The proposition judged (suggested, not_suggested) or decided (confirmed, rejected) (V5, OV4-1).
  decision_version_id    INTEGER NOT NULL REFERENCES decision_version (id),
  confidence             TEXT CHECK (confidence IN ('high', 'medium', 'low')),
  signals_json           TEXT NOT NULL DEFAULT '[]',
  rationale              TEXT,
  ai_decision_version_id INTEGER REFERENCES decision_version (id),
  ai_confidence          TEXT CHECK (ai_confidence IN ('high', 'medium', 'low')),
  ai_rationale           TEXT,
  ai_judged_head_sha     TEXT,
  observed_head_sha      TEXT,
  rejected_at_head_sha   TEXT,
  judged_at              TEXT,
  decided_by             TEXT,
  decided_at             TEXT,
  version                INTEGER NOT NULL DEFAULT 1,
  UNIQUE (decision_id, pr_number)
);

-- One per PR × component × fact key (D14, OVC4). Classification, the PR-state label and
-- "Dependency not verified" are derived at read time, so they aren't columns (K-2, OV5-10).
CREATE TABLE assessment (
  id                     INTEGER PRIMARY KEY,
  pr_number              INTEGER NOT NULL CHECK (pr_number > 0),
  component_id           TEXT NOT NULL REFERENCES component (id),
  fact_key               TEXT NOT NULL,
  -- For display and citations; GitHub's base.sha isn't stored (K-11).
  pr_head_sha            TEXT NOT NULL,
  mapping_version        INTEGER NOT NULL,
  status                 TEXT NOT NULL CHECK (status IN ('ready', 'failed', 'outdated')),
  relevance_json         TEXT NOT NULL,
  changed_elements_json  TEXT NOT NULL,
  -- Component commit SHA, path, lines, blob SHA and a digest per citation; never code.
  citations_json         TEXT NOT NULL,
  uncertain_reads_json   TEXT NOT NULL DEFAULT '[]',
  uncertain_reasons_json TEXT NOT NULL DEFAULT '[]',
  source_observation_id  INTEGER NOT NULL REFERENCES source_observation (id),
  -- The AI's explanation (≤ 3 sentences); never states the PR state or classification (W5).
  explanation            TEXT,
  next_actions_json      TEXT NOT NULL DEFAULT '[]',
  prompt_version         TEXT,
  model                  TEXT,
  created_at             TEXT NOT NULL,
  updated_at             TEXT NOT NULL,
  UNIQUE (pr_number, component_id, fact_key)
);

-- Impacts only, per persona (FR-RV-10, SM-4). Availability and allowedActions are derived (W2).
CREATE TABLE review_item (
  id                     INTEGER PRIMARY KEY,
  persona_id             TEXT NOT NULL,
  pr_number              INTEGER NOT NULL CHECK (pr_number > 0),
  component_id           TEXT NOT NULL REFERENCES component (id),
  current_assessment_id  INTEGER NOT NULL REFERENCES assessment (id),
  reviewed_assessment_id INTEGER REFERENCES assessment (id),
  state                  TEXT NOT NULL CHECK (state IN ('needs_review', 'snoozed', 'resolved')),
  outcome                TEXT CHECK (outcome IN ('confirmed', 'not_relevant', 'dismissed')),
  snooze_until           TEXT,
  updated_since_review   INTEGER NOT NULL DEFAULT 0 CHECK (updated_since_review IN (0, 1)),
  version                INTEGER NOT NULL DEFAULT 1,
  UNIQUE (persona_id, pr_number, component_id),
  CHECK ((state = 'snoozed') = (snooze_until IS NOT NULL)),
  CHECK ((state = 'resolved') = (outcome IS NOT NULL))
);

-- The persona × task cursor (D13, OVC6, V-17) and the newest catch-up's saved view, IDs only (R2-8).
CREATE TABLE catchup_state (
  persona_id      TEXT NOT NULL,
  task_id         INTEGER NOT NULL,
  window_start    TEXT,
  last_catchup_at TEXT,
  last_run_id     TEXT,
  last_view_json  TEXT,
  version         INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (persona_id, task_id)
);

-- Every human or system mutation of app state writes one row in the same transaction (INV-12);
-- undo-latest walks human rows only (D10, V-21).
CREATE TABLE audit_event (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  at              TEXT NOT NULL,
  -- A persona ID, or 'system'.
  actor           TEXT NOT NULL,
  entity_type     TEXT NOT NULL CHECK (entity_type IN ('component', 'decision', 'decision_version', 'pr_link', 'source_observation', 'assessment', 'review_item', 'catchup_state')),
  entity_id       TEXT NOT NULL,
  action          TEXT NOT NULL,
  before_json     TEXT,
  after_json      TEXT,
  undoes_event_id INTEGER REFERENCES audit_event (id)
);

CREATE INDEX audit_event_entity ON audit_event (entity_type, entity_id, id);
CREATE INDEX source_observation_current ON source_observation (subject_kind, subject_id, observation_no DESC);
CREATE INDEX assessment_pair ON assessment (pr_number, component_id);
CREATE INDEX pr_link_pr ON pr_link (pr_number);

-- ── ops tables (kept across resets, INV-18) ─────────────────────────────────────────────────────

-- Mode or variant change implies a reset (design §4).
CREATE TABLE app_setting (
  key   TEXT PRIMARY KEY CHECK (key IN ('mode', 'variant', 'reset_epoch', 'study_persona_id')),
  value TEXT NOT NULL
);

-- Spend cap: each attempt reserves its worst-case cost before dispatch (R2-12, V-23, INV-31).
CREATE TABLE llm_ledger (
  id                INTEGER PRIMARY KEY,
  at                TEXT NOT NULL,
  -- The UTC day the attempt counts against, across restarts and resets.
  day               TEXT NOT NULL,
  run_id            TEXT,
  purpose           TEXT NOT NULL CHECK (purpose IN ('extract_decisions', 'explain_impact', 'judge_link', 'extract_changes')),
  model             TEXT NOT NULL,
  max_input_tokens  INTEGER NOT NULL CHECK (max_input_tokens > 0),
  max_output_tokens INTEGER NOT NULL CHECK (max_output_tokens > 0),
  reserved_max_cost REAL NOT NULL CHECK (reserved_max_cost >= 0),
  state             TEXT NOT NULL CHECK (state IN ('reserved', 'settled', 'ambiguous')),
  input_tokens      INTEGER,
  output_tokens     INTEGER,
  actual_cost       REAL,
  latency_ms        INTEGER,
  outcome           TEXT
);

CREATE INDEX llm_ledger_day ON llm_ledger (day, state);

-- Source of "Updated <time>" and the run metrics (D13, NFR-CO-03).
CREATE TABLE catchup_run (
  id                 TEXT PRIMARY KEY,
  persona_id         TEXT NOT NULL,
  task_id            INTEGER,
  kind               TEXT NOT NULL CHECK (kind IN ('catchup', 'scan', 'explain')),
  mode               TEXT NOT NULL CHECK (mode IN ('fixture', 'live')),
  variant            TEXT NOT NULL CHECK (variant IN ('none', '5a', '5b')),
  window_kind        TEXT NOT NULL CHECK (window_kind IN ('automatic', 'custom')),
  since              TEXT NOT NULL,
  upper_bound        TEXT NOT NULL,
  epoch              INTEGER NOT NULL,
  status             TEXT NOT NULL CHECK (status IN ('running', 'ready', 'partial', 'failed', 'superseded', 'aborted')),
  coverage_bound     TEXT,
  stage_timings_json TEXT NOT NULL DEFAULT '{}',
  totals_json        TEXT NOT NULL DEFAULT '{}',
  started_at         TEXT NOT NULL,
  finished_at        TEXT
);

-- FR-EV-06 (Should): IDs only; full-evidence expansions are "expanded full evidence" (R2-17, UD-22).
CREATE TABLE study_event (
  id               INTEGER PRIMARY KEY,
  at               TEXT NOT NULL,
  session_id       TEXT NOT NULL,
  persona_id       TEXT,
  event            TEXT NOT NULL,
  subject_ids_json TEXT NOT NULL DEFAULT '[]'
);
