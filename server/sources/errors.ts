// Error mapping (plan §8 step 6; design §4 `source_observation`, §5 stage 2, §10; X1, X7, X9).
//
// E-1 recorded `thread_not_found` and `message_not_found` after the lone root was deleted, and
// `not_in_channel` after the bot lost access to the channel.
//
// Outcomes for the pipeline:
//   deleted  — a thread- or message-level "not found": positive evidence of deletion; sets deleted_at,
//              counts as read and never makes a run Partial (X7, X9)
//   failed   — channel-level and access errors, 429s, timeouts and anything unknown: an ordinary
//              failure (sets last_failed_at; Partial for a window thread), never a deletion (X7)
//   page_cap — the per-run page cap: Partial upstream, with the continuation (R2-6)
import { GitHubSourceError, SlackSourceError, type GitHubErrorKind, type SlackErrorKind } from './ports.ts';

/** Our own code for the per-run page cap (not a Slack code). */
export const PAGE_CAP_CODE = 'page_cap';

/** Our own code for a refusal by the whitelist guard (not a Slack code). */
export const NOT_WHITELISTED_CODE = 'not_whitelisted';

/** Slack error codes by kind. Unknown codes are failures (`transient`), never deletions. */
export const SLACK_ERROR_CODES: Readonly<Record<string, SlackErrorKind>> = {
  // Thread- or message-level "not found": the only deletion evidence (X7, X9).
  thread_not_found: 'deleted',
  message_not_found: 'deleted',
  // Channel-level and access errors: failures, never deletions (X7).
  channel_not_found: 'channel_or_access',
  not_in_channel: 'channel_or_access',
  is_archived: 'channel_or_access',
  missing_scope: 'channel_or_access',
  not_authed: 'channel_or_access',
  invalid_auth: 'channel_or_access',
  account_inactive: 'channel_or_access',
  token_revoked: 'channel_or_access',
  token_expired: 'channel_or_access',
  no_permission: 'channel_or_access',
  access_denied: 'channel_or_access',
  ekm_access_denied: 'channel_or_access',
  team_access_not_granted: 'channel_or_access',
  [NOT_WHITELISTED_CODE]: 'channel_or_access',
  // Rate limits, timeouts and server errors.
  ratelimited: 'transient',
  rate_limited: 'transient',
  slack_webapi_rate_limited_error: 'transient',
  internal_error: 'transient',
  fatal_error: 'transient',
  service_unavailable: 'transient',
  request_timeout: 'transient',
  slack_webapi_request_error: 'transient',
  slack_webapi_http_error: 'transient',
  ETIMEDOUT: 'transient',
  ECONNRESET: 'transient',
  ECONNREFUSED: 'transient',
  ENOTFOUND: 'transient',
  EAI_AGAIN: 'transient',
  [PAGE_CAP_CODE]: 'page_cap',
};

export function slackErrorKind(code: string): SlackErrorKind {
  return Object.hasOwn(SLACK_ERROR_CODES, code) ? (SLACK_ERROR_CODES[code] as SlackErrorKind) : 'transient';
}

export function slackError(code: string, message?: string): SlackSourceError {
  return new SlackSourceError(slackErrorKind(code), code, message);
}

/** A Slack Web API failure given as an HTTP status (429 has no `error` body field). */
export function slackErrorFromHttpStatus(status: number): SlackSourceError {
  return new SlackSourceError('transient', String(status));
}

export function githubErrorKind(status: number, opts?: { readonly rateLimitRemaining?: number | null }): GitHubErrorKind {
  if (status === 404 || status === 410) return 'not_found';
  if (status === 429) return 'rate_limited';
  if (status === 403 && opts?.rateLimitRemaining === 0) return 'rate_limited';
  if (status === 401 || status === 403) return 'auth';
  return 'transient';
}

/** A GitHub REST failure by HTTP status; a 403 with no remaining rate limit is a rate limit, not auth. */
export function githubErrorFromHttpStatus(status: number, opts?: { readonly rateLimitRemaining?: number | null }): GitHubSourceError {
  return new GitHubSourceError(githubErrorKind(status, opts), String(status));
}

export type SourceOutcome = 'deleted' | 'failed' | 'page_cap';

export interface SourceFailure {
  readonly outcome: SourceOutcome;
  readonly port: 'slack' | 'github';
  readonly kind: SlackErrorKind | GitHubErrorKind;
  /** The provider's code verbatim (or ours: page_cap, not_whitelisted). */
  readonly code: string;
}

/** Maps a source error to its pipeline outcome; null for anything that isn't a source error (rethrow it). */
export function classifySourceError(error: unknown): SourceFailure | null {
  if (error instanceof SlackSourceError) {
    const outcome: SourceOutcome = error.kind === 'deleted' ? 'deleted' : error.kind === 'page_cap' ? 'page_cap' : 'failed';
    return { outcome, port: 'slack', kind: error.kind, code: error.code };
  }
  if (error instanceof GitHubSourceError) {
    return { outcome: error.kind === 'page_cap' ? 'page_cap' : 'failed', port: 'github', kind: error.kind, code: error.code };
  }
  return null;
}
