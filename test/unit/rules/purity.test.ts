// rules/ is pure (design §3, INV-30; plan §9 acceptance): it imports nothing internal but shared/, no I/O
// module, and parsing a contract with external refs makes zero file or network reads (instrumented).
// Also plan §9 step 9: every threshold comes from rules.json, and changing it changes the rules version.
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { rulesConfigSchema, type RulesConfig } from '#shared/config.ts';
import { contractDiff } from '../../../server/rules/contractDiff.ts';
import { effectiveRulesVersion } from '../../../server/rules/rulesVersion.ts';
import { BASE_CONTRACT } from './helpers/scenario.ts';

const root = join(import.meta.dirname, '../../..');
const rulesDir = join(root, 'server/rules');
const files = (dir: string): string[] => readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? files(join(dir, n)) : n.endsWith('.ts') ? [join(dir, n)] : []));

describe('rules/ imports', () => {
  const ALLOWED = [/^#shared\//, /^\.\.?\//, /^node:crypto$/, /^diff$/, /^js-yaml$/, /^@apidevtools\/swagger-parser$/];

  it.each(files(rulesDir).map((f) => [relative(root, f), f]))('%s imports only shared/, rules/, node:crypto and the approved parsers', (_name, file) => {
    const specifiers = [...readFileSync(file, 'utf8').matchAll(/^\s*(?:import|export)\s[^'"]*?from\s+['"]([^'"]+)['"]/gm)].map((m) => m[1]!);
    for (const s of specifiers) {
      expect(ALLOWED.some((re) => re.test(s)), `${relative(root, file)} imports ${s}`).toBe(true);
      if (s.startsWith('.')) expect(join(file, '..', s).startsWith(rulesDir), `${s} leaves rules/`).toBe(true);
    }
  });
});

describe('INV-30: zero file or network reads while parsing contracts', () => {
  afterEach(() => vi.restoreAllMocks());

  it('contractDiff with local and external refs never touches fs, fetch, http or https', async () => {
    const spies = [
      vi.spyOn(fs, 'readFile'),
      vi.spyOn(fs, 'readFileSync'),
      vi.spyOn(fs.promises, 'readFile'),
      vi.spyOn(fs, 'createReadStream'),
      vi.spyOn(globalThis, 'fetch'),
      vi.spyOn(http, 'request'),
      vi.spyOn(http, 'get'),
      vi.spyOn(https, 'request'),
      vi.spyOn(https, 'get'),
    ];
    const external = BASE_CONTRACT.replace('$ref: "#/components/schemas/NotificationPreferences"', '$ref: "./prefs.yaml#/P"').replace(
      '$ref: "#/components/schemas/UserProfile"',
      '$ref: "https://schemas.example.invalid/user.json"',
    );
    const diff = await contractDiff({ headText: external, file: { status: 'modified', additions: 0, deletions: 0, patch: '' } });
    expect(diff).toMatchObject({ status: 'uncertain', reason: 'external_ref' });
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  });
});

describe('rules version (plan §9 step 9)', () => {
  const committed = rulesConfigSchema.parse(JSON.parse(readFileSync(join(root, 'config/rules.json'), 'utf8')));

  it('is derived from the committed rules.json and starts with its declared version', () => {
    expect(effectiveRulesVersion(committed)).toMatch(new RegExp(`^${committed.rulesVersion}\\+[0-9a-f]{12}$`));
    expect(effectiveRulesVersion(structuredClone(committed))).toBe(effectiveRulesVersion(committed));
  });

  it.each([
    ['the timing window', (c: RulesConfig) => ({ ...c, link: { timingWindowDays: c.link.timingWindowDays + 1 } })],
    ['the excerpt context', (c: RulesConfig) => ({ ...c, citations: { excerptContextLines: c.citations.excerptContextLines + 1 } })],
    ['an output limit', (c: RulesConfig) => ({ ...c, llmOutput: { ...c.llmOutput, judgeLinkMaxDecisions: c.llmOutput.judgeLinkMaxDecisions + 1 } })],
    ['the declared version', (c: RulesConfig) => ({ ...c, rulesVersion: 'r99' })],
  ])('changes when rules.json changes %s', (_name, change) => {
    expect(effectiveRulesVersion(change(committed))).not.toBe(effectiveRulesVersion(committed));
  });

  it('doesn’t depend on key order', () => {
    const reordered = JSON.parse(JSON.stringify({ llmOutput: committed.llmOutput, citations: committed.citations, link: committed.link, rulesVersion: committed.rulesVersion })) as RulesConfig;
    expect(effectiveRulesVersion(reordered)).toBe(effectiveRulesVersion(committed));
  });
});
