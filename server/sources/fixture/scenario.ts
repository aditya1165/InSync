// A fixture scenario in memory: the hand-written Slack and GitHub fixtures in the frozen formats
// (shared/fixtures/*), plus the file contents that live beside them (files/main/<path>,
// files/pr-<n>/<path>). parseFixtureScenario validates the formats and the cross-file consistency the
// adapters rely on, and fails fast with every problem listed.
import type { z } from 'zod';
import { issuesFixtureSchema, prFixtureSchema, repoFixtureSchema, type PrFixture } from '#shared/fixtures/github.ts';
import { slackChannelsFixtureSchema, slackThreadFixtureSchema, type SlackThreadFixture } from '#shared/fixtures/slack.ts';
import type { FixtureMessageRef } from '#shared/fixtures/time.ts';
import { gitBlobSha } from './git.ts';

export type RepoFixture = z.infer<typeof repoFixtureSchema>;
export type IssuesFixture = z.infer<typeof issuesFixtureSchema>;
export type SlackChannelsFixture = z.infer<typeof slackChannelsFixtureSchema>;
export type { PrFixture, SlackThreadFixture };

export interface FixtureScenario {
  readonly slack: {
    readonly channels: SlackChannelsFixture;
    readonly threads: readonly SlackThreadFixture[];
  };
  readonly github: {
    readonly repo: RepoFixture;
    readonly issues: IssuesFixture;
    readonly prs: readonly PrFixture[];
    /** The default branch’s post-merge file contents at reset time, by path. */
    readonly mainFiles: Readonly<Record<string, string>>;
    readonly forkFiles?: Readonly<Record<string, string>>;
    /** Each PR's head file contents, by PR number then path (files/pr-<n>/<path>). */
    readonly prFiles: Readonly<Record<number, Readonly<Record<string, string>>>>;
  };
}

export class FixtureScenarioError extends Error {
  readonly problems: readonly string[];
  constructor(problems: readonly string[]) {
    super(`invalid fixture scenario:\n- ${problems.join('\n- ')}`);
    this.name = 'FixtureScenarioError';
    this.problems = problems;
  }
}

const refKey = (r: FixtureMessageRef) => `${r.offsetMinutes}:${r.seq}`;
const refAfter = (a: FixtureMessageRef, b: FixtureMessageRef) => a.offsetMinutes > b.offsetMinutes || (a.offsetMinutes === b.offsetMinutes && a.seq > b.seq);

/** Validates every part against its shared schema and the cross-file rules; throws FixtureScenarioError. */
export function parseFixtureScenario(input: unknown): FixtureScenario {
  const problems: string[] = [];
  const raw = (input ?? {}) as { slack?: { channels?: unknown; threads?: unknown }; github?: Record<string, unknown> };
  const parse = <S extends z.ZodType>(schema: S, value: unknown, what: string): z.infer<S> | null => {
    const result = schema.safeParse(value);
    if (result.success) return result.data;
    problems.push(`${what}: ${result.error.issues.map((i) => `${i.path.join('.') || '(root)'} ${i.message}`).join('; ')}`);
    return null;
  };

  const channels = parse(slackChannelsFixtureSchema, raw.slack?.channels, 'slack/channels.json');
  const threadsIn = Array.isArray(raw.slack?.threads) ? (raw.slack.threads as unknown[]) : [];
  const threads = threadsIn.map((t, i) => parse(slackThreadFixtureSchema, t, `slack thread #${i + 1}`)).filter((t) => t !== null);
  const repo = parse(repoFixtureSchema, raw.github?.repo, 'github/repo.json');
  const issues = parse(issuesFixtureSchema, raw.github?.issues, 'github/issues.json');
  const prsIn = Array.isArray(raw.github?.prs) ? (raw.github.prs as unknown[]) : [];
  const prs = prsIn.map((p, i) => parse(prFixtureSchema, p, `github PR fixture #${i + 1}`)).filter((p) => p !== null);
  const mainFiles = (raw.github?.mainFiles ?? {}) as Record<string, string>;
  const forkFiles = raw.github?.forkFiles as Record<string, string> | undefined;
  const prFiles = (raw.github?.prFiles ?? {}) as Record<number, Record<string, string>>;
  if (problems.length > 0 || !channels || !repo || !issues) throw new FixtureScenarioError(problems.length > 0 ? problems : ['missing parts']);

  // Slack: channels exist, keys unique, replies after roots, no ts collisions within a channel.
  const channelIds = new Set<string>();
  for (const c of channels.channels) {
    if (channelIds.has(c.id)) problems.push(`slack/channels.json: duplicate channel ${c.id}`);
    channelIds.add(c.id);
  }
  const keys = new Set<string>();
  const messageIds = new Map<string, string>();
  for (const thread of threads) {
    if (keys.has(thread.key)) problems.push(`thread ${thread.key}: duplicate key`);
    keys.add(thread.key);
    if (!channelIds.has(thread.channelId)) problems.push(`thread ${thread.key}: channel ${thread.channelId} is not in slack/channels.json`);
    const [root, ...replies] = thread.messages;
    for (const reply of replies) {
      if (root && !refAfter(reply.id, root.id)) problems.push(`thread ${thread.key}: reply ${refKey(reply.id)} is not after its root ${refKey(root.id)}`);
    }
    for (const m of thread.messages) {
      const id = `${thread.channelId}/${refKey(m.id)}`;
      const other = messageIds.get(id);
      if (other !== undefined) problems.push(`thread ${thread.key}: message ${refKey(m.id)} collides with a message of thread ${other} in channel ${thread.channelId}`);
      messageIds.set(id, thread.key);
    }
  }

  // GitHub: main contents match the listed blobs.
  const listed = new Set(repo.files.map((f) => f.path));
  for (const f of repo.files) {
    const content = mainFiles[f.path];
    if (content === undefined) problems.push(`main file ${f.path}: no content in files/main/`);
    else if (gitBlobSha(content) !== f.blobSha) problems.push(`main file ${f.path}: blob SHA ${f.blobSha} doesn't match its content`);
  }
  for (const path of Object.keys(mainFiles)) if (!listed.has(path)) problems.push(`main file ${path}: content in files/main/ but not listed in repo.json`);

  // PRs: unique numbers, not issue numbers, consistent files and head contents.
  const issueNumbers = new Set(issues.issues.map((i) => i.number));
  const prNumbers = new Set<number>();
  const heads = new Set<string>([repo.headSha]);
  for (const pr of prs) {
    const what = `PR #${pr.number} (${pr.key})`;
    if (prNumbers.has(pr.number)) problems.push(`${what}: duplicate PR number`);
    prNumbers.add(pr.number);
    if (issueNumbers.has(pr.number)) problems.push(`PR #${pr.number}: number is also an issue's number (GitHub numbers issues and PRs together)`);
    if (heads.has(pr.headSha)) problems.push(`${what}: head SHA ${pr.headSha} is already used`);
    heads.add(pr.headSha);
    if (pr.updatedOffsetMinutes < pr.createdOffsetMinutes) problems.push(`${what}: updated before it was created`);
    const contents = prFiles[pr.number] ?? {};
    const headPaths = new Set(pr.headFiles.map((f) => f.path));
    for (const f of pr.headFiles) {
      const content = contents[f.path];
      if (content === undefined) problems.push(`${what}: head file ${f.path} has no content in files/pr-${pr.number}/`);
      else if (gitBlobSha(content) !== f.blobSha) problems.push(`${what}: head file ${f.path} blob SHA doesn't match its content`);
    }
    for (const path of Object.keys(contents)) if (!headPaths.has(path)) problems.push(`${what}: content for ${path} but it isn't a head file`);
    for (const f of pr.files) {
      if (f.status === 'removed' && headPaths.has(f.path)) problems.push(`${what}: removed file ${f.path} has a head version`);
      if (f.status !== 'removed' && !headPaths.has(f.path)) problems.push(`${what}: changed file ${f.path} has no head version`);
      if (f.status === 'renamed' && f.previousPath === null) problems.push(`${what}: renamed file ${f.path} has no previous path`);
    }
  }

  for (const key of Object.keys(prFiles)) {
    if (!prNumbers.has(Number(key))) problems.push(`files/pr-${key}/: no PR fixture has number ${key}`);
  }

  if (problems.length > 0) throw new FixtureScenarioError(problems);
  return {
    slack: { channels, threads },
    github: { repo, issues, prs, mainFiles: { ...mainFiles }, prFiles: { ...prFiles }, ...(forkFiles ? { forkFiles: { ...forkFiles } } : {}) },
  };
}
