// Acceptance checks of plan §11 that are about structure: queries/ uses only the read repository and
// never writes (R2-4, INV-12), and the store helpers behave (transaction rollback, volume marker).
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { openDatabase, migrate } from '../../server/store/db.ts';
import { transact } from '../../server/store/tx.ts';
import { assertVolumeMarker, volumeMarkerPresent } from '../../server/store/volume.ts';

const root = join(import.meta.dirname, '../..');
const files = (d: string): string[] =>
  readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? files(join(d, n)) : n.endsWith('.ts') ? [join(d, n)] : []));

describe('queries/ is read-only (R2-4)', () => {
  const queryFiles = files(join(root, 'server/queries'));

  it('imports only the read repository from store/', () => {
    for (const f of queryFiles) {
      const imports = [...readFileSync(f, 'utf8').matchAll(/from ['"]([^'"]*\/store\/[^'"]*)['"]/g)].map((m) => m[1]!);
      for (const i of imports) expect(i, f).not.toMatch(/repos\/write|seed|tx\.ts|commands/);
    }
  });

  it('contains no SQL write statement', () => {
    for (const f of queryFiles) expect(readFileSync(f, 'utf8'), f).not.toMatch(/\b(INSERT\s+INTO|UPDATE\s+\w+\s+SET|DELETE\s+FROM)\b/i);
  });
});

describe('store helpers', () => {
  it('transact rolls back everything on a throw', () => {
    const db = openDatabase(':memory:');
    migrate(db);
    expect(() =>
      transact(db, () => {
        db.prepare("INSERT INTO app_setting (key, value) VALUES ('mode', 'fixture')").run();
        throw new Error('boom');
      }),
    ).toThrow('boom');
    expect(db.prepare('SELECT COUNT(*) FROM app_setting').pluck().get()).toBe(0);
  });

  it('the volume marker check refuses a missing marker and accepts a present one', () => {
    const dir = mkdtempSync(join(tmpdir(), 'caac-volume-'));
    try {
      expect(volumeMarkerPresent(dir)).toBe(false);
      expect(() => assertVolumeMarker(dir)).toThrow(/not mounted/);
      writeFileSync(join(dir, '.volume-marker'), '');
      expect(() => assertVolumeMarker(dir)).not.toThrow();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
