// Design §3 dependency rules (R2-4, V-12, V-13, X-4; INV-05, INV-12, INV-16, INV-30) — §14.32:
// every allowed edge passes and every forbidden edge fails, on deliberately bad samples.
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { cruise, type ICruiseResult } from 'dependency-cruiser';
import { describe, expect, it } from 'vitest';

const root = join(import.meta.dirname, '../..');
const require = createRequire(import.meta.url);
const config = require(join(root, '.dependency-cruiser.cjs')) as { forbidden: unknown[]; options: Record<string, unknown> };

async function violations(baseDir: string, paths: string[]) {
  const result = await cruise(paths, { ...config.options, validate: true, ruleSet: { forbidden: config.forbidden } as never, baseDir } as never);
  const output = result.output as ICruiseResult;
  return output.summary.violations.map((v) => `${v.rule.name}: ${v.from} → ${v.to}`);
}

describe('the project', () => {
  it('has no dependency violations', async () => {
    expect(await violations(root, ['server', 'shared', 'client'])).toEqual([]);
  }, 60_000);
});

describe('allowed edges', () => {
  it('http → commands, queries, pipeline; pipeline → named commands, queries, rules, llm, sources; llm → spend commands; commands and queries → store and rules; main → anything', async () => {
    expect(await violations(join(import.meta.dirname, 'samples/allowed'), ['server', 'client'])).toEqual([]);
  });
});

const BAD: Array<[string, string]> = [
  ['http-to-store', 'http-allowed-modules'],
  ['http-to-store', 'store-only-from-commands-and-queries'],
  ['pipeline-to-store', 'pipeline-allowed-modules'],
  ['queries-to-sources', 'queries-allowed-modules'],
  ['queries-to-llm', 'queries-allowed-modules'],
  ['queries-to-commands', 'queries-allowed-modules'],
  ['sources-to-store', 'store-only-from-commands-and-queries'],
  ['rules-to-store', 'rules-nothing-internal'],
  ['llm-sdk-outside-llm', 'openai-sdk-only-in-llm'],
  ['cycle', 'no-circular'],
  ['pipeline-unnamed-command', 'pipeline-named-commands-only'],
  ['llm-unnamed-command', 'llm-named-commands-only'],
  ['llm-to-rules', 'llm-allowed-modules'],
  ['client-to-server', 'client-shared-only'],
  ['rules-io', 'rules-no-io'],
  ['shared-node-builtin', 'shared-no-node-builtins'],
  ['imports-main', 'nothing-imports-main'],
  ['cron-library', 'no-cron-libraries'],
];

describe.each(BAD)('sample %s', (sample, rule) => {
  it(`is rejected by ${rule}`, async () => {
    const dir = join(import.meta.dirname, 'samples', sample);
    const found = await violations(dir, ['.']);
    expect(found.some((v) => v.startsWith(`${rule}:`)), found.join('\n')).toBe(true);
  });
});
