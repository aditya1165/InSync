// The GitHub port contract (plan §8 step 9): what every GitHubPort adapter must do. The fixture adapter
// runs it now; the live adapter runs it in Increment 2 against the demo-target repo.
import { describe, expect, it } from 'vitest';
import { GitHubSourceError, type GitHubPort } from '../../../../server/sources/ports.ts';
import { gitBlobSha } from '../../../../server/sources/fixture/git.ts';

export interface GitHubContractSubject {
  readonly port: GitHubPort;
  /** A time with at least one PR updated since. */
  readonly since: string;
  /** A PR with at least one changed file; `changedPath` is one of its files that exists at its head. */
  readonly pull: { readonly number: number; readonly changedPath: string };
  readonly missingPull: number;
  /** A path that exists on the default branch, and one that doesn't. */
  readonly existingPath: string;
  readonly missingPath: string;
  /** A login with at least one assigned issue. */
  readonly assignee: string;
}

const SHA = /^[0-9a-f]{40}$/;

export function describeGitHubPortContract(name: string, make: () => GitHubContractSubject | Promise<GitHubContractSubject>): void {
  describe(`GitHubPort contract: ${name}`, () => {
    it('reports the default branch head', async () => {
      const s = await make();
      const head = await s.port.getDefaultBranchHead();
      expect(head.branch).not.toBe('');
      expect(head.sha).toMatch(SHA);
    });

    it('lists PRs updated since a time, newest first, consistent with getPull', async () => {
      const s = await make();
      const pulls = await s.port.listPullsUpdatedSince(s.since);
      expect(pulls.length).toBeGreaterThan(0);
      for (const [i, pr] of pulls.entries()) {
        expect(pr.updatedAt >= s.since).toBe(true);
        if (i > 0) expect(pr.updatedAt <= (pulls[i - 1]?.updatedAt ?? '')).toBe(true);
        const detail = await s.port.getPull(pr.number);
        expect(detail).toMatchObject({ number: pr.number, title: pr.title, state: pr.state, authorLogin: pr.authorLogin });
        expect(detail.headSha).toMatch(SHA);
        expect(detail.merged).toBe(detail.state === 'merged');
        expect(detail.baseRef).not.toBe('');
      }
    });

    it('PR files carry line counts and either a bare @@ patch or none', async () => {
      const s = await make();
      const files = await s.port.listPullFiles(s.pull.number);
      expect(files.length).toBeGreaterThan(0);
      for (const file of files) {
        expect(file.additions).toBeGreaterThanOrEqual(0);
        expect(file.deletions).toBeGreaterThanOrEqual(0);
        if (file.patch !== null) expect(file.patch.startsWith('@@ ')).toBe(true);
        if (file.status === 'renamed') expect(file.previousPath).not.toBeNull();
      }
      expect(files.map((f) => f.path)).toContain(s.pull.changedPath);
    });

    it('a missing PR is not_found', async () => {
      const s = await make();
      const error = await s.port.getPull(s.missingPull).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(GitHubSourceError);
      expect((error as GitHubSourceError).kind).toBe('not_found');
    });

    it('file contents match their blob SHAs and the tree; a missing path is null', async () => {
      const s = await make();
      const head = await s.port.getDefaultBranchHead();
      const tree = await s.port.getTree(head.sha);
      const file = await s.port.getFileAtRef(s.existingPath, head.sha);
      expect(file?.blobSha).toBe(gitBlobSha(file?.content ?? ''));
      expect(tree.find((e) => e.path === s.existingPath)?.blobSha).toBe(file?.blobSha);
      await expect(s.port.getFileAtRef(s.missingPath, head.sha)).resolves.toBeNull();
      const atHead = await s.port.getFileAtRef(s.pull.changedPath, (await s.port.getPull(s.pull.number)).headSha);
      expect(atHead?.blobSha).toBe(gitBlobSha(atHead?.content ?? ''));
    });

    it('lists only issues assigned to the login, never PRs', async () => {
      const s = await make();
      const issues = await s.port.listIssuesAssignedTo(s.assignee);
      expect(issues.length).toBeGreaterThan(0);
      for (const issue of issues) expect(issue.assigneeLogins).toContain(s.assignee);
      const prNumbers = new Set((await s.port.listPullsUpdatedSince('1970-01-01T00:00:00.000Z')).map((p) => p.number));
      for (const issue of issues) expect(prNumbers.has(issue.number)).toBe(false);
      const error = await s.port.getIssue(s.pull.number).catch((e: unknown) => e);
      expect((error as GitHubSourceError).kind).toBe('not_found');
    });
  });
}
