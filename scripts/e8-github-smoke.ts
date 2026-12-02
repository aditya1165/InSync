import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { limitsConfigSchema, sourcesConfigSchema, type SourceBlock } from '#shared/config.ts';
import { githubLoginSchema, prNumberSchema, taskIdSchema } from '#shared/ids.ts';
import { changedOperations, contractDiff } from '../server/rules/contractDiff.ts';
import { loadFixtureScenario } from '../server/sources/fixture/load.ts';
import { createFixtureTestbed } from '../server/sources/fixture/sources.ts';
import { createLiveGitHubPort } from '../server/sources/live/github.ts';
import { GitHubSourceError, type GitHubPort } from '../server/sources/ports.ts';
import { observePull } from '../server/sources/subjects.ts';
import { createUrlBuilders } from '../server/sources/urls.ts';

interface SmokeInput {
  sources: SourceBlock;
  assignee: string;
  taskId: number;
  pullNumbers: readonly number[];
}

export async function githubSmoke(github: GitHubPort, input: SmokeInput) {
  const { sources, assignee, taskId, pullNumbers } = input;
  const { owner, repo, defaultBranch, contractPath } = sources.github;
  const urls = createUrlBuilders({ githubOwner: owner, githubRepo: repo, slackWorkspaceDomain: sources.slack.workspaceDomain });
  const head = await github.getDefaultBranchHead();
  const assigned = await github.listIssuesAssignedTo(assignee);
  const expectedTask = assigned.find((issue) => issue.number === taskId && issue.state === 'open');
  const pulls = [];
  for (const number of pullNumbers) {
    const pull = await observePull(github, number, { workspaceDomain: sources.slack.workspaceDomain });
    let excludedFromIssues = false;
    try {
      await github.getIssue(number);
    } catch (error) {
      if (!(error instanceof GitHubSourceError) || error.kind !== 'not_found') throw error;
      excludedFromIssues = !assigned.some((issue) => issue.number === number);
    }
    const filesUrl = urls.pullRequestFiles(number);
    if (pull.kind !== 'observed') {
      pulls.push({ number, filesUrl, excludedFromIssues, patchStatus: pull.kind, code: pull.code });
      continue;
    }
    const file = pull.files.find(({ path, previousPath }) => path === contractPath || previousPath === contractPath) ?? null;
    const text = file && file.path === contractPath && file.status !== 'removed'
      ? (await github.getFileAtRef(contractPath, pull.prHeadSha))?.content ?? null : null;
    const diff = await contractDiff({ headText: text, file });
    const operations = changedOperations(diff);
    pulls.push({
      number, filesUrl, excludedFromIssues, patchStatus: diff.status,
      ...(diff.status === 'uncertain' ? { code: diff.reason } : {}),
      ...(file ? { additions: file.additions, deletions: file.deletions } : {}),
      changedOperationCount: operations.length,
    });
  }
  const assignedTaskFound = expectedTask !== undefined;
  const defaultBranchMatches = head.branch === defaultBranch;
  return {
    repo: `${owner}/${repo}`,
    assignedTaskFound, defaultBranchMatches, pulls,
    ok: assignedTaskFound && defaultBranchMatches && pulls.length > 0 && pulls.every((pull) =>
      pull.excludedFromIssues && pull.patchStatus === 'diffed' && (pull.changedOperationCount ?? 0) > 0),
  };
}

function readConfig(name: string): unknown {
  return JSON.parse(readFileSync(new URL(`../config/${name}.json`, import.meta.url), 'utf8'));
}

async function main() {
  const [mode, login, issue, ...numbers] = process.argv.slice(2);
  const sources = sourcesConfigSchema.parse(readConfig('sources'));
  const limits = limitsConfigSchema.parse(readConfig('limits'));
  if (mode === '--fixture' && login === undefined) {
    const scenario = loadFixtureScenario(fileURLToPath(new URL('../fixtures/scenario', import.meta.url)));
    const testbed = createFixtureTestbed({ scenario, sources: sources.fixture, startAt: new Date().toISOString(), historyPageSize: limits.slack.historyPageSize });
    const task = scenario.github.issues.issues[0]!;
    const contractPrs = scenario.github.prs.filter(({ files }) => files.some(({ path }) => path === sources.fixture.github.contractPath));
    const report = await githubSmoke(testbed.github, {
      sources: sources.fixture, assignee: task.assignees[0]!, taskId: task.number, pullNumbers: contractPrs.map(({ number }) => number),
    });
    return { mode: 'fixture', ...report };
  }
  if (mode !== '--live' || !login || !issue || numbers.length === 0) {
    throw new Error('Usage: node scripts/e8-github-smoke.ts --fixture or --live ASSIGNEE ISSUE PR [PR ...]');
  }
  const source = sources.live;
  const token = process.env.GITHUB_TOKEN?.trim();
  if (!source || !token) throw new Error('Configure live GitHub in config/sources.json and set GITHUB_TOKEN.');
  const pullNumbers = [...new Set(numbers.map((number) => prNumberSchema.parse(Number(number))))];
  const assignee = githubLoginSchema.parse(login);
  const taskId = taskIdSchema.parse(Number(issue));
  let tokenExpiresAt: string | null = null;
  const inspectHeaders: typeof fetch = async (url, options) => {
    const response = await fetch(url, options);
    if (response.ok) {
      const expiration = response.headers.get('github-authentication-token-expiration');
      const time = expiration === null ? NaN : Date.parse(expiration);
      if (Number.isFinite(time)) tokenExpiresAt = new Date(time).toISOString();
    }
    return response;
  };
  const github = createLiveGitHubPort({
    ...source.github, token, pageSize: limits.github.pageSize, concurrency: limits.concurrency.github, fetch: inspectHeaders,
  });
  const report = await githubSmoke(github, { sources: source, assignee, taskId, pullNumbers });
  // A browser with permission to access the private repository verifies the page destination.
  return { mode: 'live', ...report, tokenExpiresAt, manualChecks: ['Open each PR-files link.', ...(tokenExpiresAt === null ? ['Verify token expiration in GitHub settings.'] : [])] };
}

if (import.meta.main) {
  try {
    const report = await main();
    process.stdout.write(JSON.stringify(report, null, 2) + '\n');
    if (!report.ok) process.exitCode = 1;
  } catch (error) {
    const message = error instanceof GitHubSourceError ? `GitHub read failed with ${error.kind} (${error.code}).`
      : error instanceof Error ? error.message : 'GitHub smoke check failed.';
    process.stderr.write(message + '\n');
    process.exitCode = 1;
  }
}
