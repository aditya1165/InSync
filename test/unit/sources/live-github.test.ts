import { Buffer } from 'node:buffer';
import { describe, expect, it, vi } from 'vitest';
import { gitBlobSha } from '../../../server/sources/fixture/git.ts';
import { createLiveGitHubPort } from '../../../server/sources/live/github.ts';
import { describeGitHubPortContract } from './contract/github-port-contract.ts';

const head = 'a'.repeat(40);
const pullHead = 'b'.repeat(40);
const filename = 'api/schema.yaml';
const before = 'name: old\n';
const after = 'name: new\n';
const start = '2026-06-03T00:00:00.000Z';
const older = '2026-06-02T00:00:00Z';
const base = { owner: 'example', repo: 'sandbox', defaultBranch: 'main', pageSize: 2, concurrency: 2, token: 'test-token' };
const prefix = '/repos/example/sandbox';
const next = { link: '<https://another.example/must-not-follow>; rel="last", <https://another.example/must-not-follow>; rel="next"' };
const pull = {
  number: 7, title: 'Change the schema', state: 'open', draft: false, user: { login: 'engineer' },
  updated_at: start, merged_at: null, body: null, created_at: older, merged: false,
  changed_files: 2, head: { sha: pullHead }, base: { ref: 'main' },
};
const assigned = { number: 3, state: 'open', title: 'Update component', assignees: [{ login: 'developer' }] };
const renamed = { filename, status: 'renamed', previous_filename: 'api/old.yaml', additions: 1, deletions: 1, patch: '@@ -1 +1 @@\n-name: old\n+name: new' };
const content = (text: string) => ({ type: 'file', encoding: 'base64', sha: gitBlobSha(text), content: Buffer.from(text).toString('base64') });

function mockGitHub() {
  const fetch = vi.fn(async (input: string | URL | Request, _init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input);
    const page = url.searchParams.get('page');
    const ref = url.searchParams.get('ref');
    if (url.origin !== 'https://api.github.com' || !url.pathname.startsWith(prefix)) throw new Error('Unexpected repo');
    switch (url.pathname.slice(prefix.length)) {
      case '/branches/main':
        return Response.json({ name: 'main', commit: { sha: head } });
      case '/pulls':
        if (page === '1') return Response.json([{ ...pull, number: 9, state: 'closed', merged_at: start }, pull], { headers: next });
        if (page === '2') return Response.json([{ ...pull, number: 5, updated_at: older }], { headers: next });
        return Response.json([]);
      case '/pulls/9':
        return Response.json({ ...pull, number: 9, state: 'closed', merged: true, merged_at: start });
      case '/pulls/7':
        return Response.json(pull);
      case '/pulls/5':
        return Response.json({ ...pull, number: 5, updated_at: older });
      case '/pulls/7/files':
        return page === '1'
          ? Response.json([renamed], { headers: next })
          : Response.json([{ filename: 'README.md', status: 'modified', additions: 0, deletions: 0 }]);
      case '/contents/api/schema.yaml':
        return Response.json(content(ref === pullHead ? after : before));
      case `/git/trees/${head}`:
        return Response.json({ truncated: false, tree: [{ path: filename, type: 'blob', sha: gitBlobSha(before) }] });
      case '/issues':
        return page === '1'
          ? Response.json([{ ...assigned, number: 7, pull_request: {} }], { headers: next })
          : Response.json([assigned, { ...assigned, number: 11, assignees: [{ login: 'other' }] }]);
      case '/issues/7':
        return Response.json({ ...assigned, number: 7, pull_request: {} });
      case '/issues/3':
        return Response.json(assigned);
      default:
        return new Response(null, { status: 404 });
    }
  });
  return { fetch, port: createLiveGitHubPort({ ...base, fetch }) };
}

describeGitHubPortContract('live REST with synthetic responses', () => ({
  port: mockGitHub().port, since: start, pull: { number: 7, changedPath: filename }, missingPull: 99,
  existingPath: filename, missingPath: 'missing.yaml', assignee: 'developer',
}));

describe('live GitHub REST adapter', () => {
  it('paginates at the configured size, stops beyond the window, and keeps requests on the allowed repo', async () => {
    const { port, fetch } = mockGitHub();
    expect((await port.listPullsUpdatedSince(start)).map(({ number, state }) => [number, state])).toEqual([[9, 'merged'], [7, 'open']]);
    expect(fetch).toHaveBeenCalledTimes(2);
    for (const [index, [input, init]] of fetch.mock.calls.entries()) {
      const url = input as URL;
      expect(url.pathname).toBe(`${prefix}/pulls`);
      expect(Object.fromEntries(url.searchParams)).toEqual({
        state: 'all', sort: 'updated', direction: 'desc', page: String(index + 1), per_page: '2',
      });
      expect(init).toMatchObject({ method: 'GET', redirect: 'error', headers: { authorization: 'Bearer test-token' } });
    }
  });

  it('preserves patch counts and leaves an omitted patch unknown across pages', async () => {
    const { port } = mockGitHub();
    await expect(port.listPullFiles(7)).resolves.toEqual([
      { path: filename, status: 'renamed', previousPath: 'api/old.yaml', additions: 1, deletions: 1, patch: renamed.patch },
      { path: 'README.md', status: 'modified', previousPath: null, additions: 0, deletions: 0, patch: null },
    ]);
  });

  it('returns not_found for an inaccessible ref and never treats a truncated tree as proof of absence', async () => {
    const inaccessible = mockGitHub().port;
    await expect(inaccessible.getFileAtRef('missing.yaml', pullHead)).rejects.toMatchObject({ kind: 'not_found', code: '404' });
    const fetch = vi.fn().mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(Response.json({ truncated: true, tree: [] }));
    const port = createLiveGitHubPort({ ...base, fetch });
    await expect(port.getFileAtRef('missing.yaml', head)).rejects.toMatchObject({ kind: 'page_cap', code: 'truncated_tree' });
  });

  it('uses a blob at the returned SHA when GitHub omits inline contents', async () => {
    const payload = content(after);
    const fetch = vi.fn().mockResolvedValueOnce(Response.json({ ...payload, encoding: 'none', content: '' }))
      .mockResolvedValueOnce(Response.json(payload));
    const port = createLiveGitHubPort({ ...base, fetch });
    await expect(port.getFileAtRef(filename, pullHead)).resolves.toEqual({ path: filename, ref: pullHead, blobSha: payload.sha, content: after });
    expect(fetch.mock.calls[1]?.[0]).toHaveProperty('pathname', `${prefix}/git/blobs/${payload.sha}`);
  });

  it('honors Retry-After and maps ordinary authentication failures separately', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(new Response(null, { status: 503, headers: { 'Retry-After': '0' } }))
      .mockResolvedValueOnce(Response.json(pull))
      .mockResolvedValueOnce(new Response(null, { status: 403, headers: { 'Retry-After': '60' } }))
      .mockResolvedValueOnce(new Response(null, { status: 403 }));
    const port = createLiveGitHubPort({ ...base, fetch });
    await expect(port.getPull(7)).resolves.toMatchObject({ number: 7 });
    await expect(port.getPull(7)).rejects.toMatchObject({ kind: 'rate_limited', code: '403' });
    await expect(port.getPull(7)).rejects.toMatchObject({ kind: 'auth', code: '403' });
    expect(fetch).toHaveBeenCalledTimes(4);
  });

  it('refuses dot segments before making an outbound request', async () => {
    const { port, fetch } = mockGitHub();
    await expect(port.getFileAtRef('api/../schema.yaml', head)).rejects.toBeInstanceOf(TypeError);
    expect(fetch).not.toHaveBeenCalled();
  });
});
