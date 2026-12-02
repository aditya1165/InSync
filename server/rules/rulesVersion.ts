// The effective rules version (plan §9 step 9; design §6 fact key, OV-10). Pure.
// rules.json's declared version plus a digest of the whole file's content, so changing any threshold
// changes the version (and so every fact key) without a manual bump. A change to rule logic in code
// still needs a bump of `rulesVersion` in config/rules.json.
import type { RulesConfig } from '#shared/config.ts';
import { digestOf } from './text.ts';

export function effectiveRulesVersion(config: RulesConfig): string {
  return `${config.rulesVersion}+${digestOf('caac-rules/1', config).slice(0, 12)}`;
}
