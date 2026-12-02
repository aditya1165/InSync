// Canary (design §14 row 38, R2-13; plan §13.4): an off-script synthetic canary placed next to the
// approved scenario data in a test-only overlay never reaches fixtures/, the database file or the logs,
// and the offline scenario still passes. Static checks also cover code paths that could write fixtures.
import { randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { Browser } from '../api/harness.ts';
import { createGoldenHarness } from '../golden/harness/index.ts';
import { FIXTURES_DIR, REPO_ROOT, prByKey, threadByKey, treeHash } from '../../scripts/fixture-tools.ts';

/** The canary prefix, assembled at runtime so the repository never contains it as a literal. */
const CANARY_PREFIX = ['caac', 'canary'].join('-');
const CANARY_PATTERN = new RegExp(`${CANARY_PREFIX}-[0-9a-f]{8}-`, 'i');

/** A fresh canary for one run: off-script text that must never be stored, recorded or logged. */
function makeCanary(): string {
  return `${CANARY_PREFIX}-${randomUUID()}`;
}

function files(dir: string, keep: (path: string) => boolean): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return ['node_modules', '.git', 'samples'].includes(e.name) ? [] : files(path, keep);
    return keep(path) ? [path] : [];
  });
}

/** File-writing APIs of node:fs and node:fs/promises. */
const FS_WRITES = /\b(writeFile|writeFileSync|appendFile|appendFileSync|createWriteStream|copyFile|copyFileSync|cp|cpSync|rename|renameSync|mkdir|mkdirSync|rm|rmSync|unlink|unlinkSync|symlink|symlinkSync|truncate|truncateSync)\b/;
const IMPORTS_FS = /from\s+['"](?:node:)?fs(?:\/promises)?['"]|require\(\s*['"](?:node:)?fs/;

describe('no recording code (R2-13; plan §13.4 "no code path can write into fixtures/")', () => {
  const serverFiles = files(join(REPO_ROOT, 'server'), (p) => /\.(ts|tsx)$/.test(p));

  it('sources/ and llm/ (the modules that read fixtures) never use a file-writing API', () => {
    const offenders = serverFiles
      .filter((f) => /server\/(sources|llm)\//.test(f))
      .filter((f) => {
        const text = readFileSync(f, 'utf8');
        return IMPORTS_FS.test(text) && FS_WRITES.test(text);
      })
      .map((f) => relative(REPO_ROOT, f));
    expect(offenders).toEqual([]);
  });

  it('no server file both names the fixtures folder and uses a file-writing API', () => {
    const offenders = serverFiles
      .filter((f) => {
        const text = readFileSync(f, 'utf8');
        return /['"`/]fixtures\b/.test(text) && IMPORTS_FS.test(text) && FS_WRITES.test(text);
      })
      .map((f) => relative(REPO_ROOT, f));
    expect(offenders).toEqual([]);
  });

  it('the scripts that touch fixtures/ write only derived fields and materialized LLM fixtures, never source data', () => {
    // fixture-tools is the one writer: `generate` rewrites derived fields from the hand-written files,
    // `materialize` writes fixtures/llm and fixtures/variants from drafts. Neither has a Slack, GitHub or
    // OpenAI client; this guards that no live client is ever imported there.
    const text = readFileSync(join(REPO_ROOT, 'scripts/fixture-tools.ts'), 'utf8');
    const imports = [...text.matchAll(/^import[^;]*from\s+['"]([^'"]+)['"]/gm)].map((m) => m[1]);
    expect(imports.filter((i) => /@slack\/|octokit|openai|^(node:)?(https?|net|tls)$/i.test(i!))).toEqual([]);
    expect(text).not.toMatch(/\bfetch\(/);
  });
});

describe('canary strings', () => {
  it('a canary is fresh per run and never appears in fixtures/, config/, server/, client/ or shared/', () => {
    expect(makeCanary()).not.toBe(makeCanary());
    expect(makeCanary()).toMatch(CANARY_PATTERN);
    const scanned = ['fixtures', 'config', 'server', 'client', 'shared'].flatMap((d) => files(join(REPO_ROOT, d), () => true));
    expect(scanned.length).toBeGreaterThan(0);
    for (const f of scanned) expect(CANARY_PATTERN.test(readFileSync(f, 'utf8')), relative(REPO_ROOT, f)).toBe(false);
  });

  it('the fixtures tree hash is stable, so a changed hash after a run would show a write', () => {
    expect(treeHash(FIXTURES_DIR)).toBe(treeHash(FIXTURES_DIR));
  });

  it('§14.38 preserves the offline scenario and keeps a source canary out of fixtures, SQLite and logs', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'caac-canary-'));
    const databaseFile = join(dir, 'app.sqlite');
    const h = await createGoldenHarness({ databaseFile });
    try {
      const before = treeHash(FIXTURES_DIR);
      const canary = makeCanary();
      await h.reset();
      const offTopic = threadByKey(h.scenario, 'T4a');
      const root = offTopic.messages[0]!;
      h.control.timeline.postMessage({
        channelId: offTopic.channelId, threadRoot: root.id, user: root.user, text: canary,
        id: { offsetMinutes: -1, seq: 90 },
      });
      const pr = prByKey(h.scenario, 'D');
      h.control.timeline.editPrBody({ number: pr.number, body: `${pr.body} ${canary}` });
      h.llm.script({ task: 'extract_decisions', match: (input) => JSON.stringify(input).includes(canary), output: { candidates: [] } });
      const expected = [['A', 'B'], ['C'], ['G']];
      for (const [i, id] of [1, 2, 4].entries()) {
        const run = await h.catchup('alex', id);
        expect(run.status).toBe('ready');
        expect(run.cards.flatMap((card) => card.kind === 'impact' ? [card.pr.number] : []).sort()).toEqual(expected[i]!.map((key) => prByKey(h.scenario, key).number).sort());
      }
      expect((await h.scan('alex')).status).toBe('ready');
      const browser = new Browser(h.app);
      await browser.login('alex');
      expect((await browser.get('/api/tasks')).statusCode).toBe(200);
      expect(h.logs.lines().length).toBeGreaterThan(0);
      expect(treeHash(FIXTURES_DIR)).toBe(before);
      expect(h.logs.lines().join('\n')).not.toContain(canary);
      for (const path of [databaseFile, `${databaseFile}-wal`]) {
        if (existsSync(path)) expect(readFileSync(path).includes(Buffer.from(canary))).toBe(false);
      }
    } finally {
      await h.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
