-- Preserve the fixture clock's origin across restarts so the stored thread IDs still resolve.
ALTER TABLE app_setting RENAME TO app_setting_previous;
CREATE TABLE app_setting (
  key TEXT PRIMARY KEY CHECK (key IN ('mode', 'variant', 'reset_epoch', 'study_persona_id', 'reset_at')),
  value TEXT NOT NULL
);
INSERT INTO app_setting SELECT key, value FROM app_setting_previous;
DROP TABLE app_setting_previous;
