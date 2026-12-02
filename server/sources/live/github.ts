import { Buffer } from 'node:buffer';
import { setTimeout as sleep } from 'node:timers/promises';
import { z } from 'zod';
import { createLimiter } from '#shared/concurrency.ts';
import { githubErrorFromHttpStatus } from '../errors.ts';
import { issuesFromListing, prStateOf } from '../normalize.ts';
import { GitHubSourceError, type GitHubPort, type PullDetail, type PullFile, type PullSummary } from '../ports.ts';

const sha = z.string().regex(/^[0-9a-f]{40}$/);
const state = z.enum(['open', 'closed']);
const number = z.int().positive();
const login = z.object({ login: z.string().min(1) });
const pullSummary = z.object({
  number, state, title: z.string(), draft: z.boolean(), user: login.nullable(),
  updated_at: z.iso.datetime(), merged_at: z.iso.datetime().nullable(),
});
const revisionFields = z.object({
  body: z.string().nullable(), created_at: z.iso.datetime(),
  head: z.object({ sha }), base: z.object({ ref: z.string().min(1), sha: sha.optional() }),
});
const pullListing = pullSummary.extend(revisionFields.partial().shape);
const pullDetail = pullSummary.extend({ ...revisionFields.shape, merged: z.boolean(), changed_files: z.int().nonnegative() });
const pullFile = z.object({
  filename: z.string().min(1), status: z.enum(['added', 'removed', 'modified', 'renamed', 'copied', 'changed', 'unchanged']),
  previous_filename: z.string().min(1).optional(), additions: z.int().nonnegative(), deletions: z.int().nonnegative(),
  patch: z.string().nullish(),
});
const issue = z.object({ number, state, title: z.string(), assignees: z.array(login), pull_request: z.object({}).optional() });
const file = z.object({ type: z.literal('file'), sha, encoding: z.enum(['base64', 'none']), content: z.string() });
const blob = z.object({ sha, encoding: z.literal('base64'), content: z.string() });
const tree = z.object({
  truncated: z.boolean(), tree: z.array(z.object({ type: z.enum(['blob', 'tree', 'commit']), path: z.string().min(1), sha })),
});
const branch = z.object({ name: z.string().min(1), commit: z.object({ sha }) });
const requestTimeoutMs = 8_000;
const pullFilesLimit = 3_000;

interface LiveGitHubOptions {
  owner: string;
  repo: string;
  defaultBranch: string;
  pageSize: number;
  concurrency: number;
  token: string;
  fetch?: typeof globalThis.fetch;
}

function encodeSegment(value: string): string {
  if (!value || value === '.' || value === '..') throw new TypeError('Expected a GitHub path segment.');
  return encodeURIComponent(value);
}

function summaryOf(raw: z.infer<typeof pullSummary>, merged = raw.merged_at !== null): PullSummary {
  return { number: raw.number, title: raw.title, state: prStateOf({ ...raw, merged }), updatedAt: new Date(raw.updated_at).toISOString(), authorLogin: raw.user?.login ?? 'ghost' };
}

function detailOf(raw: z.infer<typeof pullSummary> & z.infer<typeof revisionFields>, merged: boolean): PullDetail {
  return {
    ...summaryOf(raw, merged), createdAt: new Date(raw.created_at).toISOString(), body: raw.body ?? '',
    headSha: raw.head.sha, baseRef: raw.base.ref, ...(raw.base.sha ? { baseSha: raw.base.sha } : {}), merged,
  };
}

function listingItem(raw: z.infer<typeof issue>) {
  return { number: raw.number, title: raw.title, state: raw.state, assigneeLogins: raw.assignees.map(({ login }) => login), isPullRequest: raw.pull_request !== undefined };
}

function fileChange(raw: z.infer<typeof pullFile>): PullFile[] {
  if (raw.status === 'unchanged') return [];
  const status = raw.status === 'copied' ? 'added' : raw.status === 'changed' ? 'modified' : raw.status;
  if (status === 'renamed' && raw.previous_filename === undefined) throw new GitHubSourceError('transient', 'invalid_response');
  return [{ path: raw.filename, status, previousPath: status === 'renamed' ? raw.previous_filename! : null, additions: raw.additions, deletions: raw.deletions, patch: raw.patch ?? null }];
}

function decodeContent(encoded: string): string {
  try {
    const base64 = z.base64().parse(encoded.replace(/\s/g, ''));
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(Buffer.from(base64, 'base64'));
  } catch {
    throw new GitHubSourceError('transient', 'invalid_content');
  }
}

function retryDelay(headers: Headers, attempt: number, now: number): number {
  const retryAfter = headers.get('retry-after');
  if (retryAfter !== null) {
    if (/^\d+$/.test(retryAfter)) return Number(retryAfter) * 1000;
    const date = Date.parse(retryAfter);
    if (Number.isFinite(date)) return Math.max(0, date - now);
  }
  if (headers.get('x-ratelimit-remaining') === '0') {
    const reset = headers.get('x-ratelimit-reset');
    if (reset !== null && /^\d+$/.test(reset)) return Math.max(0, Number(reset) * 1000 - now);
  }
  return 250 * (attempt + 1);
}

/** Read-only REST client bound to the configured repository. Provider URLs are never followed. */
export function createLiveGitHubPort(options: LiveGitHubOptions): GitHubPort {
  const root = `https://api.github.com/repos/${encodeSegment(options.owner)}/${encodeSegment(options.repo)}/`;
  const pageSize = String(Math.min(z.int().positive().parse(options.pageSize), 100));
  const requests = createLimiter(options.concurrency);
  const fetch = options.fetch ?? globalThis.fetch;
  const headers = {
    accept: 'application/vnd.github+json',
    authorization: `Bearer ${options.token}`,
    'x-github-api-version': '2022-11-28',
  };

  async function read<T>(path: string, schema: z.ZodType<T>, query?: Record<string, string>) {
    const url = new URL(root + path);
    if (query) url.search = new URLSearchParams(query).toString();
    const deadline = Date.now() + requestTimeoutMs;
    const signal = AbortSignal.timeout(requestTimeoutMs);
    try {
      const release = await requests.acquire(signal);
      try {
        for (let attempt = 0; ; attempt += 1) {
          const response = await fetch(url, { method: 'GET', headers, redirect: 'error', signal });
          if (response.ok) {
            const data = schema.safeParse(await response.json());
            if (!data.success) throw new GitHubSourceError('transient', 'invalid_response');
            return { data: data.data, hasNext: /;\s*rel="next"/.test(response.headers.get('link') ?? '') };
          }
          await response.body?.cancel();
          const remaining = response.headers.get('x-ratelimit-remaining');
          const error = response.status === 403 && response.headers.has('retry-after')
            ? new GitHubSourceError('rate_limited', '403')
            : githubErrorFromHttpStatus(response.status, { rateLimitRemaining: remaining === '0' ? 0 : null });
          const now = Date.now();
          const delay = retryDelay(response.headers, attempt, now);
          if (attempt === 2 || (error.kind !== 'rate_limited' && response.status < 500) || now + delay >= deadline) throw error;
          await sleep(delay, undefined, { signal });
        }
      } finally {
        release();
      }
    } catch (error) {
      if (error instanceof GitHubSourceError) throw error;
      throw new GitHubSourceError('transient', signal.aborted ? 'timeout' : 'transport_error');
    }
  }

  async function* pages<T>(path: string, item: z.ZodType<T>, filters: Record<string, string> = {}) {
    const schema = z.array(item);
    for (let page = 1; ; page += 1) {
      const { data, hasNext } = await read(path, schema, { ...filters, page: String(page), per_page: pageSize });
      yield data;
      if (!hasNext) return;
      if (data.length === 0) throw new GitHubSourceError('transient', 'invalid_pagination');
    }
  }

  async function getTree(ref: string) {
    const { data } = await read(`git/trees/${encodeSegment(ref)}`, tree, { recursive: '1' });
    if (data.truncated) throw new GitHubSourceError('page_cap', 'truncated_tree');
    return data.tree.filter(({ type }) => type === 'blob').map(({ path, sha }) => ({ path, blobSha: sha }));
  }

  async function getPull(prNumber: number) {
    const { data } = await read(`pulls/${number.parse(prNumber)}`, pullDetail);
    return detailOf(data, data.merged);
  }

  return {
    async getDefaultBranchHead() {
      const { data } = await read(`branches/${encodeSegment(options.defaultBranch)}`, branch);
      return { branch: data.name, sha: data.commit.sha };
    },
    async listPullsUpdatedSince(since) {
      const boundary = Date.parse(since);
      if (!Number.isFinite(boundary)) throw new TypeError('Expected a GitHub listing start time.');
      const pulls = new Map<number, PullSummary>();
      for await (const page of pages('pulls', pullListing, { state: 'all', sort: 'updated', direction: 'desc' })) {
        for (const pr of page) {
          if (Date.parse(pr.updated_at) < boundary || pulls.has(pr.number)) continue;
          const revision = revisionFields.safeParse(pr);
          pulls.set(pr.number, revision.success && revision.data.base.sha
            ? detailOf({ ...pr, ...revision.data }, pr.merged_at !== null) : summaryOf(pr));
        }
        if (page.some((pr) => Date.parse(pr.updated_at) < boundary)) break;
      }
      return [...pulls.values()].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt) || b.number - a.number);
    },
    getPull,
    async listPullFiles(prNumber) {
      const path = `pulls/${number.parse(prNumber)}`;
      const files: z.infer<typeof pullFile>[] = [];
      for await (const page of pages(`${path}/files`, pullFile)) {
        files.push(...page);
        if (files.length >= pullFilesLimit) {
          const { data } = await read(path, pullDetail);
          if (data.changed_files > files.length) throw new GitHubSourceError('page_cap', 'pull_files_limit');
          break;
        }
      }
      if (new Set(files.map((item) => item.filename)).size !== files.length) {
        throw new GitHubSourceError('transient', 'invalid_pagination');
      }
      return files.flatMap(fileChange);
    },
    async getFileAtRef(path, ref) {
      const location = path.split('/').map(encodeSegment).join('/');
      const result = await read(`contents/${location}`, file, { ref }).catch(async (error: unknown) => {
        if (!(error instanceof GitHubSourceError) || error.kind !== 'not_found') throw error;
        // The contents endpoint uses 404 for a missing path, a missing ref, or lost access.
        if ((await getTree(ref)).some((entry) => entry.path === path)) throw error;
        return null;
      });
      if (!result) return null;
      const { data } = result;
      const encoded = data.encoding === 'base64' ? data.content : (await read(`git/blobs/${data.sha}`, blob)).data.content;
      return { path, ref, blobSha: data.sha, content: decodeContent(encoded) };
    },
    getTree,
    async listIssuesAssignedTo(assignee) {
      const assigned = new Map<number, z.infer<typeof issue>>();
      for await (const page of pages('issues', issue, { state: 'all', assignee })) {
        for (const item of page) assigned.set(item.number, item);
      }
      return issuesFromListing([...assigned.values()].map(listingItem))
        .filter((task) => task.assigneeLogins.some((user) => user.toLowerCase() === assignee.toLowerCase()));
    },
    async getIssue(issueNumber) {
      const { data } = await read(`issues/${number.parse(issueNumber)}`, issue);
      const [task] = issuesFromListing([listingItem(data)]);
      if (!task) throw new GitHubSourceError('not_found', '404');
      return task;
    },
  };
}
