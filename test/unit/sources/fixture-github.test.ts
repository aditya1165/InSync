// The fixture GitHub adapter (plan §8 step 1) and its timeline mutations.
import { describe, expect, it } from 'vitest';
import { issuesFromListing, prStateOf } from '../../../server/sources/normalize.ts';
import { GitHubSourceError } from '../../../server/sources/ports.ts';
import { DAY, LOGIN, MAIN_FILES, PATCH, PR_FILES, blobSha, iso, sha, syntheticScenario } from './synthetic.ts';
import { makeTestbed } from './testbed.ts';

async function rejection(promise: Promise<unknown>): Promise<GitHubSourceError> {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(GitHubSourceError);
  return error as GitHubSourceError;
}

describe('repository', () => {
  it('reports the default branch head', async () => {
    const { github } = makeTestbed();
    await expect(github.getDefaultBranchHead()).resolves.toEqual({ branch: 'main', sha: sha('0') });
  });

  it('serves file contents with Git blob SHAs at a branch or commit; a missing path is null', async () => {
    const { github } = makeTestbed();
    const widget = MAIN_FILES['web/widget.ts'] ?? '';
    await expect(github.getFileAtRef('web/widget.ts', 'main')).resolves.toEqual({ path: 'web/widget.ts', ref: 'main', blobSha: blobSha(widget), content: widget });
    expect((await github.getFileAtRef('web/widget.ts', sha('0')))?.content).toBe(widget);
    await expect(github.getFileAtRef('web/added.ts', 'main')).resolves.toBeNull();
  });

  it('serves a PR head as the fork point plus the PR changes', async () => {
    const { github } = makeTestbed();
    expect((await github.getFileAtRef('web/widget.ts', sha('a')))?.content).toBe(PR_FILES[10]?.['web/widget.ts']);
    expect((await github.getFileAtRef('web/other.ts', sha('a')))?.content).toBe(MAIN_FILES['web/other.ts']);
    expect((await github.getFileAtRef('web/added.ts', sha('c')))?.content).toBe(PR_FILES[12]?.['web/added.ts']);
    await expect(github.getFileAtRef('web/lib/helper.ts', sha('d'))).resolves.toBeNull();
  });

  it('an unknown ref is not_found', async () => {
    const { github } = makeTestbed();
    expect((await rejection(github.getFileAtRef('web/widget.ts', sha('9')))).kind).toBe('not_found');
    expect((await rejection(github.getTree(sha('9')))).kind).toBe('not_found');
  });

  it('lists the tree with blob SHAs, sorted by path', async () => {
    const { github } = makeTestbed();
    const tree = await github.getTree('main');
    expect(tree.map((e) => e.path)).toEqual(['api/contract.yaml', 'web/lib/helper.ts', 'web/other.ts', 'web/widget.ts']);
    for (const entry of tree) expect(entry.blobSha).toBe(blobSha(MAIN_FILES[entry.path] ?? ''));
  });
});

describe('pull requests', () => {
  it('lists PRs updated since a time, newest first, with rebased timestamps', async () => {
    const { github } = makeTestbed();
    const pulls = await github.listPullsUpdatedSince(iso(-10 * DAY));
    expect(pulls.map((p) => p.number)).toEqual([10, 11, 12]);
    expect(pulls[0]).toEqual({ number: 10, title: 'Change A', state: 'open', updatedAt: iso(-1 * DAY), authorLogin: LOGIN.two });
    expect((await github.listPullsUpdatedSince(iso(-1 * DAY))).map((p) => p.number)).toEqual([10]);
  });

  it('returns the PR object: head SHA, body, state, base branch, merged', async () => {
    const { github } = makeTestbed();
    const open = await github.getPull(10);
    expect(open).toMatchObject({ number: 10, headSha: sha('a'), baseRef: 'main', state: 'open', merged: false, authorLogin: LOGIN.two });
    expect(open.body).toContain('/archives/');
    expect(await github.getPull(11)).toMatchObject({ state: 'draft', merged: false });
    expect(await github.getPull(12)).toMatchObject({ state: 'merged', merged: true });
    expect(await github.getPull(13)).toMatchObject({ state: 'closed', merged: false });
    expect((await rejection(github.getPull(99))).kind).toBe('not_found');
  });

  it('PR files carry additions and deletions; a missing patch is modeled; a truncated one is served as is', async () => {
    const { github } = makeTestbed();
    expect(await github.listPullFiles(10)).toEqual([
      { path: 'web/widget.ts', status: 'modified', previousPath: null, additions: 1, deletions: 1, patch: PATCH.widget },
    ]);
    expect((await github.listPullFiles(11))[0]?.patch).toBeNull();
    const merged = await github.listPullFiles(12);
    expect(merged[0]).toMatchObject({ patch: PATCH.truncated, additions: 1, deletions: 1 });
    expect(merged[1]).toMatchObject({ path: 'web/added.ts', status: 'added', additions: 1, deletions: 0 });
    expect((await rejection(github.listPullFiles(99))).kind).toBe('not_found');
  });

  it('a PR created after the clock does not exist yet', async () => {
    const scenario = syntheticScenario();
    const later = { ...scenario.github.prs[0]!, number: 20, key: 'Z', headSha: sha('e'), createdOffsetMinutes: 60, updatedOffsetMinutes: 60 };
    const { github, control } = makeTestbed({
      scenario: { ...scenario, github: { ...scenario.github, prs: [...scenario.github.prs, later], prFiles: { ...scenario.github.prFiles, 20: scenario.github.prFiles[10]! } } },
    });
    expect((await rejection(github.getPull(20))).kind).toBe('not_found');
    expect((await github.listPullsUpdatedSince(iso(-1))).map((p) => p.number)).not.toContain(20);
    control.clock.advance(60 * 60_000);
    expect((await github.listPullsUpdatedSince(iso(-1))).map((p) => p.number)).toContain(20);
  });
});

describe('issues (tasks)', () => {
  it('lists the issues assigned to a login, never a PR', async () => {
    const { github } = makeTestbed();
    expect((await github.listIssuesAssignedTo(LOGIN.one)).map((i) => i.number)).toEqual([1, 2]);
    const two = await github.listIssuesAssignedTo(LOGIN.two);
    expect(two.map((i) => i.number)).toEqual([2, 3]);
    expect(two[0]).toEqual({ number: 2, title: 'Task two', state: 'closed', assigneeLogins: [LOGIN.one, LOGIN.two] });
  });

  it('getIssue returns an issue; a PR number is not a task', async () => {
    const { github } = makeTestbed();
    await expect(github.getIssue(3)).resolves.toMatchObject({ number: 3, title: 'Task three' });
    expect((await rejection(github.getIssue(10))).kind).toBe('not_found');
    expect((await rejection(github.getIssue(77))).kind).toBe('not_found');
  });

  it('the listing normalizer drops PRs, which GitHub lists as issues (PC §9, E-8)', () => {
    const issues = issuesFromListing([
      { number: 5, title: 'A PR', state: 'open', assigneeLogins: [LOGIN.one], isPullRequest: true },
      { number: 4, title: 'An issue', state: 'open', assigneeLogins: [LOGIN.one], isPullRequest: false },
      { number: 1, title: 'Another', state: 'closed', assigneeLogins: [], isPullRequest: false },
    ]);
    expect(issues).toEqual([
      { number: 1, title: 'Another', state: 'closed', assigneeLogins: [] },
      { number: 4, title: 'An issue', state: 'open', assigneeLogins: [LOGIN.one] },
    ]);
  });

  it('derives one PR state from GitHub state, draft and merged', () => {
    expect(prStateOf({ state: 'open', draft: false, merged: false })).toBe('open');
    expect(prStateOf({ state: 'open', draft: true, merged: false })).toBe('draft');
    expect(prStateOf({ state: 'closed', draft: false, merged: true })).toBe('merged');
    expect(prStateOf({ state: 'closed', draft: false, merged: false })).toBe('closed');
  });
});

describe('timeline mutations', () => {
  it('a push gives a new head and regenerated patches; the old head stays readable', async () => {
    const { github, control } = makeTestbed();
    control.clock.advance(10 * 60_000);
    control.timeline.pushPr({ number: 10, headFiles: [{ path: 'web/widget.ts', content: 'export const a = 1;\nexport const b = 4;\n' }] });
    const pull = await github.getPull(10);
    expect(pull.headSha).toMatch(/^[0-9a-f]{40}$/);
    expect(pull.headSha).not.toBe(sha('a'));
    expect(pull.updatedAt).toBe(iso(10));
    expect(await github.listPullFiles(10)).toEqual([
      {
        path: 'web/widget.ts',
        status: 'modified',
        previousPath: null,
        additions: 1,
        deletions: 1,
        patch: '@@ -1,2 +1,2 @@\n export const a = 1;\n-export const b = 2;\n+export const b = 4;',
      },
    ]);
    expect((await github.getFileAtRef('web/widget.ts', pull.headSha))?.content).toBe('export const a = 1;\nexport const b = 4;\n');
    expect((await github.getFileAtRef('web/widget.ts', sha('a')))?.content).toBe(PR_FILES[10]?.['web/widget.ts']);
  });

  it('a body edit changes the body (and the title when given)', async () => {
    const { github, control } = makeTestbed();
    control.timeline.editPrBody({ number: 10, body: 'A new body.' });
    expect(await github.getPull(10)).toMatchObject({ title: 'Change A', body: 'A new body.' });
    control.timeline.editPrBody({ number: 10, title: 'Renamed', body: 'Another body.' });
    expect(await github.getPull(10)).toMatchObject({ title: 'Renamed', body: 'Another body.' });
  });

  it('a merge into the default branch keeps the head and changes the default branch', async () => {
    const { github, control } = makeTestbed();
    control.timeline.mergePr({ number: 10, into: 'main', mode: 'squash' });
    expect(await github.getPull(10)).toMatchObject({ state: 'merged', merged: true, baseRef: 'main', headSha: sha('a') });
    const head = await github.getDefaultBranchHead();
    expect(head.sha).not.toBe(sha('0'));
    expect((await github.getFileAtRef('web/widget.ts', 'main'))?.content).toBe(PR_FILES[10]?.['web/widget.ts']);
    // The earlier default-branch commit is still readable by SHA.
    expect((await github.getFileAtRef('web/widget.ts', sha('0')))?.content).toBe(MAIN_FILES['web/widget.ts']);
  });

  it('merge modes give different default-branch commits', async () => {
    const shas = new Set<string>();
    for (const mode of ['merge', 'squash', 'rebase'] as const) {
      const { github, control } = makeTestbed();
      control.timeline.mergePr({ number: 10, into: 'main', mode });
      shas.add((await github.getDefaultBranchHead()).sha);
    }
    expect(shas.size).toBe(3);
  });

  it('a merge into a release branch leaves the default branch alone (X8)', async () => {
    const { github, control } = makeTestbed();
    control.timeline.mergePr({ number: 11, into: 'release-1', mode: 'merge' });
    expect(await github.getPull(11)).toMatchObject({ state: 'merged', merged: true, baseRef: 'release-1' });
    expect((await github.getDefaultBranchHead()).sha).toBe(sha('0'));
  });

  it('setPrState closes or reopens a PR', async () => {
    const { github, control } = makeTestbed();
    control.timeline.setPrState({ number: 10, state: 'closed' });
    expect(await github.getPull(10)).toMatchObject({ state: 'closed', merged: false });
    control.timeline.setPrState({ number: 10, state: 'draft' });
    expect((await github.getPull(10)).state).toBe('draft');
  });

  it('a default-branch file change moves main but not an open PR head (the fork point)', async () => {
    const { github, control } = makeTestbed();
    control.timeline.changeDefaultBranchFile({ path: 'web/other.ts', content: 'export const other = 2;\n' });
    expect((await github.getDefaultBranchHead()).sha).not.toBe(sha('0'));
    const tree = await github.getTree('main');
    expect(tree.find((e) => e.path === 'web/other.ts')?.blobSha).toBe(blobSha('export const other = 2;\n'));
    expect((await github.getFileAtRef('web/other.ts', sha('a')))?.content).toBe(MAIN_FILES['web/other.ts']);
    control.timeline.changeDefaultBranchFile({ path: 'web/other.ts', content: null });
    expect((await github.getTree('main')).map((e) => e.path)).not.toContain('web/other.ts');
  });

  it('refuses a mutation of an unknown PR', () => {
    const { control } = makeTestbed();
    expect(() => control.timeline.editPrBody({ number: 99, body: 'x' })).toThrow();
  });
});

describe('faults by PR', () => {
  it('fail the PR, its files and reads at its head; other PRs are unaffected', async () => {
    const { github, control } = makeTestbed();
    control.faults.inject({ port: 'github', prNumber: 10 }, { port: 'github', kind: 'transient', code: '502' }, null);
    expect((await rejection(github.getPull(10))).code).toBe('502');
    expect((await rejection(github.listPullFiles(10))).kind).toBe('transient');
    expect((await rejection(github.getFileAtRef('web/widget.ts', sha('a')))).code).toBe('502');
    await expect(github.getPull(12)).resolves.toBeTruthy();
    await expect(github.getFileAtRef('web/widget.ts', 'main')).resolves.toBeTruthy();
  });
});
