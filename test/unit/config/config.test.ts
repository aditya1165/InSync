// The committed config files validate, and a secret-shaped value in any config file fails (INV-13).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { findSecretShapedValues, limitsConfigSchema, rosterConfigSchema, rulesConfigSchema, sourcesConfigSchema } from '#shared/config.ts';

const load = (name: string) => JSON.parse(readFileSync(join(import.meta.dirname, '../../../config', name), 'utf8')) as Record<string, unknown>;

const FILES = [
  ['roster.json', rosterConfigSchema],
  ['sources.json', sourcesConfigSchema],
  ['rules.json', rulesConfigSchema],
  ['limits.json', limitsConfigSchema],
] as const;

// Fake, secret-shaped test values. They are assembled at runtime so the source itself holds no
// token-shaped literal (a gitleaks scan before publishing stays clean).
const SECRETS = [
  ['xox', 'b-1234567890-abcdefghij'],
  ['xap', 'p-1-A0123456789-abcdef'],
  ['gh', 'p_abcdefghijklmnopqrstuvwxyz0123'],
  ['github', '_pat_11ABCDEFG0123456789_abcdefghij'],
  ['s', 'k-proj-abcdefghijklmnopqrstuv'],
  ['AK', 'IAABCDEFGHIJKLMNOP'],
  ['-----BEGIN RSA PRIVATE', ' KEY-----'],
  ['eyJhbGciOiJIUzI1NiJ9', '.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcdefghijklmnop'],
].map(([a, b]) => `${a}${b}`);

/** Replace the first string found anywhere in `value` with `replacement`. */
function plant(value: unknown, replacement: string): unknown {
  let done = false;
  const visit = (v: unknown): unknown => {
    if (done) return v;
    if (typeof v === 'string') {
      done = true;
      return replacement;
    }
    if (Array.isArray(v)) return v.map(visit);
    if (v !== null && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, visit(x)]));
    return v;
  };
  const out = visit(value);
  if (!done) throw new Error('no string to plant into');
  return out;
}

describe.each(FILES)('config/%s', (name, schema) => {
  it('validates', () => {
    const result = schema.safeParse(load(name));
    expect(result.success, result.success ? '' : JSON.stringify(result.error.issues)).toBe(true);
  });

  it('rejects a planted secret anywhere in it (INV-13)', () => {
    const result = schema.safeParse(plant(load(name), SECRETS[0]!) as never);
    expect(result.success).toBe(false);
  });

  it('contains no secret-shaped value', () => {
    expect(findSecretShapedValues(load(name))).toEqual([]);
  });
});

describe('secret detection', () => {
  it.each(SECRETS)('detects %s', (secret) => {
    expect(findSecretShapedValues({ nested: [{ value: `prefix ${secret}` }] })).toEqual(['$.nested[0].value']);
  });

  it('checks object keys as well as values', () => {
    expect(findSecretShapedValues({ map: { [SECRETS[2]!]: 'value' } })).toEqual([`$.map.${SECRETS[2]} (key)`]);
  });

  it('leaves ordinary identifiers alone', () => {
    expect(findSecretShapedValues({ a: 'useUserProfile', b: 'sk', c: 'C0FXBACKAPI', d: 'xoxo' })).toEqual([]);
  });
});

describe('roster', () => {
  it('rejects an identity for an unknown persona and an unknown study persona', () => {
    const roster = load('roster.json') as { studyPersonaId: string; identities: { fixture: Record<string, unknown> } };
    expect(rosterConfigSchema.safeParse({ ...roster, studyPersonaId: 'nobody' }).success).toBe(false);
    expect(rosterConfigSchema.safeParse({ ...roster, identities: { fixture: { ...roster.identities.fixture, nobody: { slackUserId: 'U0X', githubLogin: 'x' } } } }).success).toBe(false);
  });

  it('rejects a persona with no identity in a mode block', () => {
    const roster = load('roster.json') as { personas: unknown[] };
    expect(rosterConfigSchema.safeParse({ ...roster, personas: [...roster.personas, { id: 'extra', displayName: 'Extra', role: 'Tester' }] }).success).toBe(false);
  });
});
