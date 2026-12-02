// Source guards (plan §8 step 3; FR-SRC-03, NFR-PR-01 with UD-17, UD-24 and UD-26; S-3).
//
// - The whitelist guard refuses a channel or repo that isn't whitelisted **before any call**, so S-3's
//   channel is never fetched. A refused channel is a `channel_or_access` failure (code `not_whitelisted`):
//   the item shows "Evidence unavailable", never "Deleted in Slack" (X7).
// - The window guard enforces NFR-PR-01 per run: reads inside the window, plus the bounded exceptions:
//   thread starts up to 30 days before the window in whitelisted channels (UD-17), known decision
//   threads, allowlisted threads referenced by candidate PRs (UD-17), and tracked PRs re-read outside
//   the window (UD-24, UD-26). An out-of-window read is a pipeline bug, so it throws SourceGuardError,
//   which classifySourceError doesn't treat as a source failure.
// - Per run, file and tree reads are limited to refs the run may inspect: the default branch (name and
//   the head it reported), the heads of candidate and tracked PRs once read, and the commits stored
//   assessments cite (`pinnedRefs`). Issue reads are limited to the persona's logins and tasks.
import type { SourceBlock } from '#shared/config.ts';
import { threadKey } from './cache.ts';
import { clampLookback, extractReferencedThreads, MAX_LOOKBACK_DAYS } from './discovery.ts';
import { NOT_WHITELISTED_CODE, slackError } from './errors.ts';
import { hasPullRevisions, type GitHubPort, type SlackPort } from './ports.ts';
import { addDays, compareSlackTs, isoToSlackTs } from './slackTime.ts';

export { MAX_LOOKBACK_DAYS, NOT_WHITELISTED_CODE };

export type GuardReason = 'repo_not_whitelisted' | 'outside_window' | 'host_not_allowlisted' | 'invalid_url_part';

/** A guard refused a read or a URL. Never a source failure: the caller asked for something it may not have. */
export class SourceGuardError extends Error {
  readonly reason: GuardReason;
  constructor(reason: GuardReason, message: string) {
    super(message);
    this.name = 'SourceGuardError';
    this.reason = reason;
  }
}

export interface Whitelist {
  isChannelAllowed(channelId: string): boolean;
  isRepoAllowed(owner: string, repo: string): boolean;
  readonly repo: { readonly owner: string; readonly repo: string };
  readonly defaultBranch: string;
  /** `<workspace>.slack.com`, for permalinks and referenced-thread extraction. */
  readonly workspaceDomain: string;
}

export function createWhitelist(block: SourceBlock): Whitelist {
  const channels = new Set(block.slack.channels.filter((c) => c.whitelisted).map((c) => c.id));
  const repo = { owner: block.github.owner, repo: block.github.repo };
  return {
    isChannelAllowed: (channelId) => channels.has(channelId),
    isRepoAllowed: (owner, name) => owner === repo.owner && name === repo.repo,
    repo,
    defaultBranch: block.github.defaultBranch,
    workspaceDomain: block.slack.workspaceDomain,
  };
}

function refuseChannel(whitelist: Whitelist, channelId: string): void {
  if (!whitelist.isChannelAllowed(channelId)) throw slackError(NOT_WHITELISTED_CODE, `channel ${channelId} is not whitelisted`);
}

/** A Slack port that refuses non-whitelisted channels with zero calls to `port`. */
export function guardSlackPort(port: SlackPort, whitelist: Whitelist): SlackPort {
  return {
    async readHistory(channelId, window, cursor) {
      refuseChannel(whitelist, channelId);
      return port.readHistory(channelId, window, cursor);
    },
    async readThread(channelId, rootTs, cursor, replyWindow) {
      refuseChannel(whitelist, channelId);
      return port.readThread(channelId, rootTs, cursor, replyWindow);
    },
    async getChannel(channelId) {
      refuseChannel(whitelist, channelId);
      return port.getChannel(channelId);
    },
  };
}

/**
 * A GitHub port for `target`, created only if `target` is the whitelisted repo; otherwise
 * SourceGuardError('repo_not_whitelisted') and `create` is never called (zero calls).
 */
export function guardGitHubPort(target: { readonly owner: string; readonly repo: string }, whitelist: Whitelist, create: () => GitHubPort): GitHubPort {
  if (!whitelist.isRepoAllowed(target.owner, target.repo)) {
    throw new SourceGuardError('repo_not_whitelisted', `repo ${target.owner}/${target.repo} is not whitelisted`);
  }
  return create();
}

export interface ThreadId {
  readonly channelId: string;
  readonly rootTs: string;
}

export interface WindowGuardInput {
  /** The run's window (ISO); null for an evidence re-fetch outside a run (only known subjects). */
  readonly window: { readonly since: string; readonly upperBound: string } | null;
  /** limits.window.lookbackDays, capped at MAX_LOOKBACK_DAYS. */
  readonly lookbackDays: number;
  readonly whitelist: Whitelist;
  /** Known decision threads (queries/). */
  readonly knownThreads: Iterable<ThreadId>;
  /** PRs with a stored assessment or link the persona can see (UD-24, UD-26). */
  readonly trackedPrs: Iterable<number>;
  /** Commits stored assessments cite (component commits, assessed PR heads): pinned reads (OV5-5). */
  readonly pinnedRefs?: Iterable<string>;
  /** The persona's GitHub logins, whose assigned issues (tasks) may be listed. */
  readonly assigneeLogins?: Iterable<string>;
  /** The persona's task (issue) numbers. */
  readonly taskIds?: Iterable<number>;
}

export interface WindowGuard {
  /** A history read [oldest, latest) (Slack ts): whitelisted, from at most the lookback before `since`, up to the bound. */
  allowsHistory(channelId: string, range: { readonly oldest: string; readonly latest: string }): boolean;
  /** A whole-thread read: whitelisted and a window or lookback root, a known thread, or referenced by a candidate PR. */
  allowsThread(channelId: string, rootTs: string): boolean;
  /** Listing PRs updated since `since`: not earlier than the window. */
  allowsPullListing(since: string): boolean;
  /** A PR read: a candidate (listed in the window) or a tracked PR. */
  allowsPull(number: number): boolean;
  /** PRs the window listing returned become candidates if updated at or before the run's upper bound; returns those admitted. */
  admitCandidatePulls<P extends { readonly number: number; readonly updatedAt: string }>(pulls: Iterable<P>): P[];
  /** A file or tree read at `ref`: the default branch, an admitted commit, or a pinned one. */
  allowsRef(ref: string): boolean;
  /** Commits the run has seen (the default-branch head, a readable PR's head). */
  admitRefs(refs: Iterable<string>): void;
  allowsIssueListing(login: string): boolean;
  allowsIssue(number: number): boolean;
  admitIssues(numbers: Iterable<number>): void;
  /** Threads a candidate PR references; only allowlisted ones become readable, and only for a candidate (UD-17). */
  admitReferencedThreads(prNumber: number, threads: Iterable<ThreadId>): void;
}

const isTs = (ts: string) => /^\d{10}\.\d{6}$/.test(ts);

export function createWindowGuard(input: WindowGuardInput): WindowGuard {
  const lookbackDays = clampLookback(input.lookbackDays);
  const window =
    input.window === null
      ? null
      : {
          sinceMs: Date.parse(input.window.since),
          upperMs: Date.parse(input.window.upperBound),
          historyStartTs: isoToSlackTs(addDays(input.window.since, -lookbackDays)),
          upperTs: isoToSlackTs(input.window.upperBound),
        };
  const known = new Set([...input.knownThreads].map((t) => threadKey(t.channelId, t.rootTs)));
  const tracked = new Set(input.trackedPrs);
  const candidates = new Set<number>();
  const referenced = new Set<string>();
  const refs = new Set<string>([input.whitelist.defaultBranch, ...(input.pinnedRefs ?? [])]);
  const logins = new Set(input.assigneeLogins ?? []);
  const issues = new Set(input.taskIds ?? []);
  const allowed = (channelId: string) => input.whitelist.isChannelAllowed(channelId);

  return {
    allowsHistory(channelId, range) {
      if (window === null || !allowed(channelId) || !isTs(range.oldest) || !isTs(range.latest)) return false;
      return compareSlackTs(range.oldest, window.historyStartTs) >= 0 && compareSlackTs(range.latest, window.upperTs) <= 0;
    },
    allowsThread(channelId, rootTs) {
      if (!allowed(channelId) || !isTs(rootTs)) return false;
      const key = threadKey(channelId, rootTs);
      if (known.has(key) || referenced.has(key)) return true;
      return window !== null && compareSlackTs(rootTs, window.historyStartTs) >= 0 && compareSlackTs(rootTs, window.upperTs) < 0;
    },
    allowsPullListing(since) {
      const sinceMs = Date.parse(since);
      return window !== null && !Number.isNaN(sinceMs) && sinceMs >= window.sinceMs;
    },
    allowsPull(number) {
      return candidates.has(number) || tracked.has(number);
    },
    admitCandidatePulls(pulls) {
      if (window === null) return [];
      const admitted = [...pulls].filter((p) => Date.parse(p.updatedAt) <= window.upperMs);
      for (const p of admitted) candidates.add(p.number);
      return admitted;
    },
    allowsRef: (ref) => refs.has(ref),
    admitRefs(more) {
      for (const r of more) refs.add(r);
    },
    allowsIssueListing: (login) => logins.has(login),
    allowsIssue: (number) => issues.has(number),
    admitIssues(numbers) {
      for (const n of numbers) issues.add(n);
    },
    admitReferencedThreads(prNumber, threads) {
      if (!candidates.has(prNumber) && !tracked.has(prNumber)) return;
      for (const t of threads) if (allowed(t.channelId)) referenced.add(threadKey(t.channelId, t.rootTs));
    },
  };
}

function outsideWindow(what: string): SourceGuardError {
  return new SourceGuardError('outside_window', `${what} is outside the run's window and its bounded exceptions (NFR-PR-01)`);
}

/**
 * Ports for one run that enforce `guard` before every call: an out-of-window read throws
 * SourceGuardError with zero calls. The window listing admits its PRs as candidates, and a candidate's
 * title and body admit the threads it references.
 */
export function guardPortsForRun(
  ports: { readonly slack: SlackPort; readonly github: GitHubPort },
  guard: WindowGuard,
  whitelist: Whitelist,
): { readonly slack: SlackPort; readonly github: GitHubPort } {
  const { slack, github } = ports;
  return {
    slack: {
      async readHistory(channelId, window, cursor) {
        refuseChannel(whitelist, channelId);
        if (!guard.allowsHistory(channelId, window)) throw outsideWindow(`history ${channelId} [${window.oldest}, ${window.latest})`);
        return slack.readHistory(channelId, window, cursor);
      },
      async readThread(channelId, rootTs, cursor, replyWindow) {
        refuseChannel(whitelist, channelId);
        if (!guard.allowsThread(channelId, rootTs)) throw outsideWindow(`thread ${channelId}:${rootTs}`);
        return slack.readThread(channelId, rootTs, cursor, replyWindow);
      },
      async getChannel(channelId) {
        refuseChannel(whitelist, channelId);
        return slack.getChannel(channelId);
      },
    },
    github: {
      async getDefaultBranchHead() {
        const head = await github.getDefaultBranchHead();
        guard.admitRefs([head.sha]);
        return head;
      },
      async listPullsUpdatedSince(since) {
        if (!guard.allowsPullListing(since)) throw outsideWindow(`PRs updated since ${since}`);
        const pulls = guard.admitCandidatePulls(await github.listPullsUpdatedSince(since));
        for (const pull of pulls) {
          if (!hasPullRevisions(pull)) continue;
          guard.admitRefs([pull.headSha]);
          guard.admitReferencedThreads(pull.number, extractReferencedThreads([pull.title, pull.body], whitelist.workspaceDomain));
        }
        return pulls;
      },
      async getPull(number) {
        if (!guard.allowsPull(number)) throw outsideWindow(`PR #${number}`);
        const pull = await github.getPull(number);
        guard.admitRefs([pull.headSha]);
        guard.admitReferencedThreads(number, extractReferencedThreads([pull.title, pull.body], whitelist.workspaceDomain));
        return pull;
      },
      async listPullFiles(number) {
        if (!guard.allowsPull(number)) throw outsideWindow(`files of PR #${number}`);
        return github.listPullFiles(number);
      },
      async getFileAtRef(path, ref) {
        if (!guard.allowsRef(ref)) throw outsideWindow(`${path} at ${ref}`);
        return github.getFileAtRef(path, ref);
      },
      async getTree(ref) {
        if (!guard.allowsRef(ref)) throw outsideWindow(`the tree at ${ref}`);
        return github.getTree(ref);
      },
      async listIssuesAssignedTo(login) {
        if (!guard.allowsIssueListing(login)) throw outsideWindow(`issues assigned to ${login}`);
        const listed = await github.listIssuesAssignedTo(login);
        guard.admitIssues(listed.map((i) => i.number));
        return listed;
      },
      async getIssue(number) {
        if (!guard.allowsIssue(number)) throw outsideWindow(`issue #${number}`);
        return github.getIssue(number);
      },
    },
  };
}
