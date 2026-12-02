// Table classes (design §4; INV-18): `app` tables are cleared by reset; `ops` tables survive it.
// A schema test checks that every migrated table appears here and nothing else does.
import type { TableClass } from '#shared/enums.ts';

export const TABLE_CLASSES: Readonly<Record<string, TableClass>> = {
  component: 'app',
  component_path: 'app',
  component_endpoint: 'app',
  task_component: 'app',
  decision: 'app',
  decision_version: 'app',
  pr_link: 'app',
  source_observation: 'app',
  assessment: 'app',
  review_item: 'app',
  catchup_state: 'app',
  audit_event: 'app',
  app_setting: 'ops',
  llm_ledger: 'ops',
  catchup_run: 'ops',
  study_event: 'ops',
};
