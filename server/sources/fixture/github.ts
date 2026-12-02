// The fixture GitHub adapter (plan §8 step 1): issues assigned to a login with PRs filtered out (PC §9,
// E-8 note); PRs updated since a time, newest first; the PR object; PR files with patch, additions and
// deletions (a fixture may omit or truncate the patch, K-4); file contents at a ref; the tree with blob
// SHAs. Timestamps are rebased on the reset time. Every call goes through the fixture gate.
import { issuesFromListing } from '../normalize.ts';
import { GitHubSourceError, type GitHubPort } from '../ports.ts';
import type { FaultError } from './control.ts';
import type { FixtureCall, FixtureGate } from './gate.ts';
import { gitBlobSha } from './git.ts';
import type { FixtureWorld } from './world.ts';

const toError = (fault: FaultError): Error =>
  fault.port === 'github' ? new GitHubSourceError(fault.kind, fault.code) : new Error(`a ${fault.port} fault on the GitHub port`);

const notFound = (what: string) => new GitHubSourceError('not_found', '404', `GitHub not_found: ${what}`);

export function createFixtureGitHubPort(world: FixtureWorld, gate: FixtureGate): GitHubPort {
  const gh = world.github;
  const call = (method: string, prNumber?: number | null): FixtureCall =>
    prNumber === undefined || prNumber === null ? { port: 'github', method } : { port: 'github', method, prNumber };
  const filesAt = (ref: string) => {
    const files = gh.filesAt(ref);
    if (files === null) throw notFound(`ref ${ref}`);
    return files;
  };

  return {
    getDefaultBranchHead: () => gate.run(call('getDefaultBranchHead'), () => gh.defaultBranchHead(), toError),
    listPullsUpdatedSince: (since) =>
      gate.run(
        call('listPullsUpdatedSince'),
        () => {
          const sinceMs = Date.parse(since);
          if (Number.isNaN(sinceMs)) throw new TypeError(`fixture GitHub: not an ISO time: ${since}`);
          return gh
            .pulls()
            .filter((p) => Date.parse(p.updatedAt) >= sinceMs)
            .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt) || b.number - a.number)
            .map(({ number, title, state, updatedAt, authorLogin }) => ({ number, title, state, updatedAt, authorLogin }));
        },
        toError,
      ),
    getPull: (number) =>
      gate.run(
        call('getPull', number),
        () => {
          const pull = gh.pull(number);
          if (pull === null) throw notFound(`PR #${number}`);
          return pull;
        },
        toError,
      ),
    listPullFiles: (number) =>
      gate.run(
        call('listPullFiles', number),
        () => {
          const files = gh.pullFiles(number);
          if (files === null) throw notFound(`PR #${number}`);
          return files;
        },
        toError,
      ),
    getFileAtRef: (path, ref) =>
      gate.run(
        call('getFileAtRef', gh.pullForRef(ref)),
        () => {
          const content = filesAt(ref).get(path);
          return content === undefined ? null : { path, ref, blobSha: gitBlobSha(content), content };
        },
        toError,
      ),
    getTree: (ref) =>
      gate.run(
        call('getTree', gh.pullForRef(ref)),
        () =>
          [...filesAt(ref)]
            .map(([path, content]) => ({ path, blobSha: gitBlobSha(content) }))
            .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0)),
        toError,
      ),
    listIssuesAssignedTo: (login) =>
      gate.run(call('listIssuesAssignedTo'), () => issuesFromListing(gh.issueListing()).filter((i) => i.assigneeLogins.includes(login)), toError),
    getIssue: (number) =>
      gate.run(
        call('getIssue'),
        () => {
          const issue = issuesFromListing(gh.issueListing()).find((i) => i.number === number);
          if (!issue) throw notFound(`issue #${number}`);
          return issue;
        },
        toError,
      ),
  };
}
