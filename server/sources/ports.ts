// Read-only source ports (design §3 `sources/`; INV-01, FR-WONT-01/03). Live adapters arrive in
// Increment 2; WP1 builds the fixture adapters first. Every method reads; an architecture test fails if
// a port gains a write-like method. Adapters never return raw content to anything but the pipeline and
// the TTL cache (NFR-PR-03).
import type { Clock } from '#shared/clock.ts';
import type { PrState } from '#shared/enums.ts';

export type { Clock };

/** The real clock, or the fake clock in tests and fixture timelines. */
export type ClockPort = Clock;

// ── GitHub ────────────────────────────────────────────────────────────────────────────────────────
export interface PullSummary {
  readonly number: number;
  readonly title: string;
  readonly state: PrState;
  readonly updatedAt: string;
  readonly authorLogin: string;
}

export interface PullDetail extends PullSummary {
  readonly createdAt?: string;
  readonly body: string;
  readonly headSha: string;
  /** The base branch the PR targets or was merged into (UD-20, X8). */
  readonly baseRef: string;
  readonly baseSha?: string;
  readonly merged: boolean;
}

/** Live listings can include a complete PR revision from the same authorized request. */
export function hasPullRevisions(pull: PullSummary): pull is PullDetail & { readonly baseSha: string } {
  return 'headSha' in pull && 'baseSha' in pull && typeof pull.baseSha === 'string' && 'body' in pull;
}

export interface PullFile {
  readonly path: string;
  readonly status: 'added' | 'modified' | 'removed' | 'renamed';
  readonly previousPath: string | null;
  readonly additions: number;
  readonly deletions: number;
  /** GitHub's bare `@@` hunks; null when GitHub omits it (K-4). */
  readonly patch: string | null;
}

export interface FileAtRef {
  readonly path: string;
  readonly ref: string;
  readonly blobSha: string;
  readonly content: string;
}

export interface TreeEntry {
  readonly path: string;
  readonly blobSha: string;
}

export interface Issue {
  readonly number: number;
  readonly title: string;
  readonly state: 'open' | 'closed';
  readonly assigneeLogins: readonly string[];
}

export type GitHubErrorKind = 'not_found' | 'rate_limited' | 'transient' | 'auth' | 'page_cap';

export class GitHubSourceError extends Error {
  readonly kind: GitHubErrorKind;
  /** The provider's status or error code, verbatim. */
  readonly code: string;
  constructor(kind: GitHubErrorKind, code: string, message?: string) {
    super(message ?? `GitHub ${kind}: ${code}`);
    this.name = 'GitHubSourceError';
    this.kind = kind;
    this.code = code;
  }
}

/** The whitelisted repo only (FR-SRC-03); the adapter's guard refuses any other. */
export interface GitHubPort {
  getDefaultBranchHead(): Promise<{ readonly branch: string; readonly sha: string }>;
  /** PRs updated at or after `since`, newest first (design §5 stage 2). */
  listPullsUpdatedSince(since: string): Promise<readonly PullSummary[]>;
  getPull(number: number): Promise<PullDetail>;
  listPullFiles(number: number): Promise<readonly PullFile[]>;
  /** A file at a commit; null when the path doesn't exist there (positive evidence, V-25). */
  getFileAtRef(path: string, ref: string): Promise<FileAtRef | null>;
  getTree(ref: string): Promise<readonly TreeEntry[]>;
  listIssuesAssignedTo(login: string): Promise<readonly Issue[]>;
  getIssue(number: number): Promise<Issue>;
}

// ── Slack ─────────────────────────────────────────────────────────────────────────────────────────
export interface SlackReaction {
  readonly name: string;
  readonly users: readonly string[];
}

export interface SlackMessage {
  readonly ts: string;
  readonly user: string;
  readonly text: string;
  /** Present when the message was edited; the ts stays the same (E-1 step 2). */
  readonly editedTs: string | null;
  readonly threadTs: string | null;
  readonly replyCount: number;
  readonly latestReply: string | null;
  readonly reactions: readonly SlackReaction[];
  /** e.g. a "This message was deleted" placeholder (E-1 steps 3 and 5). */
  readonly subtype: string | null;
}

export interface SlackPage {
  readonly messages: readonly SlackMessage[];
  readonly nextCursor: string | null;
}

/**
 * The Slack error taxonomy. **Provisional until E-1** (plan §7.2): `deleted` is a thread- or
 * message-level "not found" only (X7, X9, PA6-1); channel-level and access errors are
 * `channel_or_access` and never evidence of deletion.
 */
export type SlackErrorKind = 'deleted' | 'channel_or_access' | 'transient' | 'page_cap';

export class SlackSourceError extends Error {
  readonly kind: SlackErrorKind;
  /** Slack's error code verbatim, e.g. `thread_not_found`, `not_in_channel`, `ratelimited`. */
  readonly code: string;
  constructor(kind: SlackErrorKind, code: string, message?: string) {
    super(message ?? `Slack ${kind}: ${code}`);
    this.name = 'SlackSourceError';
    this.kind = kind;
    this.code = code;
  }
}

/** Whitelisted channels only (FR-SRC-03); the adapter's guard refuses any other. */
export interface SlackReplyWindow {
  /** The root is retained even when it predates since. Both bounds are Slack timestamps. */
  readonly since: string;
  readonly before: string;
}

export interface SlackPort {
  /** Channel history (roots), oldest → latest bounds, one page. */
  readHistory(channelId: string, window: { readonly oldest: string; readonly latest: string }, cursor: string | null): Promise<SlackPage>;
  /** A whole thread: the root and every reply, with edits and reactions (OV4-2), one page. */
  readThread(channelId: string, rootTs: string, cursor: string | null, window?: SlackReplyWindow): Promise<SlackPage>;
  getChannel(channelId: string): Promise<{ readonly id: string; readonly name: string }>;
}
