// Loads a fixture scenario directory (WP7 writes fixtures/scenario/; tests use synthetic ones):
//   slack/channels.json · slack/<key>.json (one thread each)
//   github/repo.json · github/issues.json · github/prs/<letter>.json
//   github/files/main/<path> · github/files/pr-<n>/<path>
// Reads only inside `dir`, and only at boot or reset: nothing is ever written (R2-13, INV-33).
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { prFixtureSchema, repoFixtureSchema } from '#shared/fixtures/github.ts';
import { parseFixtureScenario, type FixtureScenario } from './scenario.ts';

const readJson = (path: string): unknown => JSON.parse(readFileSync(path, 'utf8'));

function jsonFiles(dir: string, skip: readonly string[] = []): string[] {
  return readdirSync(dir)
    .filter((name) => name.endsWith('.json') && !skip.includes(name))
    .sort()
    .map((name) => join(dir, name));
}

/** Every file under `dir`, by repository path (forward slashes). */
function contents(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (current: string) => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const path = join(current, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (entry.isFile()) out[relative(dir, path).split(sep).join('/')] = readFileSync(path, 'utf8');
    }
  };
  walk(dir);
  return out;
}

const isDir = (path: string) => {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
};

export function loadFixtureScenario(dir: string): FixtureScenario {
  const slackDir = join(dir, 'slack');
  const githubDir = join(dir, 'github');
  const filesDir = join(githubDir, 'files');
  const prFiles: Record<number, Record<string, string>> = {};
  if (isDir(filesDir)) {
    for (const name of readdirSync(filesDir)) {
      const match = /^pr-(\d+)$/.exec(name);
      if (match) prFiles[Number(match[1])] = contents(join(filesDir, name));
    }
  }
  const prsDir = join(githubDir, 'prs');
  const repo = repoFixtureSchema.parse(readJson(join(githubDir, 'repo.json')));
  const prs = isDir(prsDir) ? jsonFiles(prsDir).map((path) => prFixtureSchema.parse(readJson(path))) : [];
  const forkFiles = isDir(join(filesDir, 'main')) ? contents(join(filesDir, 'main')) : {};
  const mainFiles = { ...forkFiles };
  // The directory is the fork point. repo.json describes the default branch after merged PRs.
  for (const pr of prs.filter((pr) => pr.state === 'merged' && pr.baseRef === repo.defaultBranch).sort((a, b) => a.number - b.number)) {
    for (const file of pr.files) {
      if (file.status === 'removed') delete mainFiles[file.path];
      if (file.status === 'renamed' && file.previousPath) delete mainFiles[file.previousPath];
    }
    Object.assign(mainFiles, prFiles[pr.number]);
  }
  return parseFixtureScenario({
    slack: {
      channels: readJson(join(slackDir, 'channels.json')),
      threads: jsonFiles(slackDir, ['channels.json']).map(readJson),
    },
    github: {
      repo,
      issues: readJson(join(githubDir, 'issues.json')),
      prs,
      mainFiles,
      forkFiles,
      prFiles,
    },
  });
}
