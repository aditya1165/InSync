// Source-text rules: no raw HTML in the client (design §11), no interval timers or cron in server code
// (INV-16), no scenario literals in server/ or client/ (INV-20, NFR-MT-02, plan §2.5), ports with read
// methods only (INV-01), and the named command facades (design §3, V-13).
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const root = join(import.meta.dirname, '../..');

function files(dir: string, match = /\.(ts|tsx)$/): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path, match) : match.test(name) ? [path] : [];
  });
}

const serverFiles = files(join(root, 'server'));
const clientFiles = files(join(root, 'client/src'));
const read = (p: string) => readFileSync(p, 'utf8');
const rel = (p: string) => relative(root, p);

describe('client', () => {
  it('never renders raw HTML (dangerouslySetInnerHTML, innerHTML, outerHTML)', () => {
    for (const f of clientFiles) expect(read(f), rel(f)).not.toMatch(/dangerouslySetInnerHTML|\.innerHTML\b|\.outerHTML\b/);
  });
});

describe('server', () => {
  it('has no interval timers (INV-16)', () => {
    for (const f of serverFiles) expect(read(f), rel(f)).not.toMatch(/\bsetInterval\s*\(/);
  });

  it('depends on no cron or scheduler library (INV-16)', () => {
    const pkg = JSON.parse(read(join(root, 'package.json'))) as Record<string, Record<string, string> | undefined>;
    const deps = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies });
    expect(deps.filter((d) => /^(node-cron|cron|node-schedule|agenda|bree|croner|toad-scheduler)$/.test(d))).toEqual([]);
  });
});

describe('scenario literals stay out of server/ and client/ (INV-20)', () => {
  const config = (name: string) => JSON.parse(read(join(root, 'config', name))) as Record<string, unknown>;
  const roster = config('roster.json') as { personas: Array<{ id: string; displayName: string }>; identities: Record<string, Record<string, { slackUserId: string; githubLogin: string }>> };
  const sources = config('sources.json') as Record<string, { slack: { workspaceDomain: string; channels: Array<{ id: string; name: string }> }; github: { owner: string; repo: string; contractPath: string } }>;
  const literals = new Set<string>(JSON.parse(read(join(import.meta.dirname, 'scenario-literals.json'))) as string[]);
  for (const p of roster.personas) [p.id, p.displayName].forEach((v) => literals.add(v));
  for (const block of Object.values(roster.identities)) for (const id of Object.values(block)) [id.slackUserId, id.githubLogin].forEach((v) => literals.add(v));
  for (const block of Object.values(sources)) {
    literals.add(block.slack.workspaceDomain);
    for (const c of block.slack.channels) [c.id, c.name].forEach((v) => literals.add(v));
    [block.github.owner, block.github.repo, block.github.contractPath].forEach((v) => literals.add(v));
  }

  it.each([...literals].sort())('%s never appears in server/ or client/', (literal) => {
    const pattern = new RegExp(`(^|[^A-Za-z0-9_])${literal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^A-Za-z0-9_])`, 'i');
    for (const f of [...serverFiles, ...clientFiles]) expect(pattern.test(read(f)), `${literal} in ${rel(f)}`).toBe(false);
  });
});

/** Method and property names of the named interfaces in a file. */
function interfaceMembers(file: string, names: readonly string[]): Map<string, string[]> {
  const source = ts.createSourceFile(file, read(file), ts.ScriptTarget.Latest, true);
  const out = new Map<string, string[]>();
  source.forEachChild((node) => {
    if (ts.isInterfaceDeclaration(node) && names.includes(node.name.text)) {
      out.set(
        node.name.text,
        node.members.map((m) => (m.name && ts.isIdentifier(m.name) ? m.name.text : '?')),
      );
    }
  });
  return out;
}

describe('ports expose read methods only (INV-01, FR-WONT-01/03)', () => {
  const ports = interfaceMembers(join(root, 'server/sources/ports.ts'), ['GitHubPort', 'SlackPort']);

  it('declares the GitHub and Slack ports', () => {
    expect([...ports.keys()].sort()).toEqual(['GitHubPort', 'SlackPort']);
  });

  it.each(['GitHubPort', 'SlackPort'])('%s has only get/list/read methods', (name) => {
    for (const member of ports.get(name) ?? []) expect(member, `${name}.${member}`).toMatch(/^(get|list|read)[A-Z]/);
  });

  it('the LLM provider only completes requests', () => {
    expect(interfaceMembers(join(root, 'server/llm/providers/provider.ts'), ['LlmProvider']).get('LlmProvider')).toEqual(['name', 'complete']);
  });
});

describe('named command facades (design §3, V-13)', () => {
  it('the pipeline gets exactly beginRun, installObservation, submitSuggestions and finishRun', () => {
    expect(interfaceMembers(join(root, 'server/commands/pipeline-api.ts'), ['PipelineCommands']).get('PipelineCommands')).toEqual([
      'beginRun',
      'installObservation',
      'submitSuggestions',
      'finishRun',
    ]);
  });

  it('llm gets exactly reserveSpend and settleSpend', () => {
    expect(interfaceMembers(join(root, 'server/commands/spend-api.ts'), ['SpendCommands']).get('SpendCommands')).toEqual(['reserveSpend', 'settleSpend']);
  });
});
