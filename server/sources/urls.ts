// URL builders (plan §8 step 7; INV-14, PC §4.12): every user-visible link is built here from source IDs,
// for allowlisted hosts only (github.com and the configured `<workspace>.slack.com`). Model text never
// becomes a link. Each ID is validated and each path segment encoded, and the built URL's host is checked
// against the allowlist, so no input can change the host.
//
// E-1 verified Slack's direct message path and its `thread_ts` and `cid` parameters when linked in
// thread context, including when the destination is the root itself.
import { SourceGuardError } from './guards.ts';

export const GITHUB_HOST = 'github.com';

export interface UrlBuilderConfig {
  /** `<workspace>.slack.com` (config/sources.json). */
  readonly slackWorkspaceDomain: string;
  readonly githubOwner: string;
  readonly githubRepo: string;
}

export interface UrlBuilders {
  /** A message's permalink. Pass the root ts to open it in thread context. */
  slackPermalink(channelId: string, ts: string, threadTs?: string | null): string;
  pullRequest(number: number): string;
  pullRequestFiles(number: number): string;
  /** A file at a commit, optionally with a line range. */
  fileAtCommit(path: string, sha: string, lines?: { readonly start: number; readonly end: number }): string;
  /** A task (an issue). */
  issue(number: number): string;
}

const WORKSPACE_DOMAIN = /^[a-z0-9][a-z0-9-]*\.slack\.com$/;
const GITHUB_NAME = /^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,99})$/;
const CHANNEL_ID = /^[CGD][A-Z0-9]{2,}$/;
const SLACK_TS = /^\d{10}\.\d{6}$/;
const GIT_SHA = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;

function refuse(reason: 'host_not_allowlisted' | 'invalid_url_part', message: string): never {
  throw new SourceGuardError(reason, message);
}

function check(ok: boolean, what: string): void {
  if (!ok) refuse('invalid_url_part', `refused to build a link from an invalid ${what}`);
}

/** True only for an https URL on one of `hosts`. */
export function isAllowlistedUrl(url: string, hosts: readonly string[]): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  return parsed.protocol === 'https:' && parsed.username === '' && parsed.password === '' && parsed.port === '' && hosts.includes(parsed.hostname);
}

/** Throws SourceGuardError('host_not_allowlisted') for a workspace domain outside `*.slack.com`. */
export function createUrlBuilders(config: UrlBuilderConfig): UrlBuilders {
  if (!WORKSPACE_DOMAIN.test(config.slackWorkspaceDomain)) {
    refuse('host_not_allowlisted', `Slack workspace domain ${config.slackWorkspaceDomain} is not a <workspace>.slack.com host`);
  }
  for (const [what, name] of [
    ['GitHub owner', config.githubOwner],
    ['GitHub repo', config.githubRepo],
  ] as const) {
    check(GITHUB_NAME.test(name) && name !== '.' && name !== '..', what);
  }
  const hosts = [GITHUB_HOST, config.slackWorkspaceDomain];
  const repoBase = `https://${GITHUB_HOST}/${encodeURIComponent(config.githubOwner)}/${encodeURIComponent(config.githubRepo)}`;
  const verified = (url: string): string => {
    if (!isAllowlistedUrl(url, hosts)) refuse('host_not_allowlisted', 'refused to build a link to a host that is not allowlisted');
    return url;
  };
  const positive = (n: number, what: string) => check(Number.isSafeInteger(n) && n > 0, what);

  return {
    slackPermalink(channelId, ts, threadTs = null) {
      check(CHANNEL_ID.test(channelId), 'Slack channel ID');
      check(SLACK_TS.test(ts), 'Slack ts');
      if (threadTs !== null) check(SLACK_TS.test(threadTs), 'Slack thread ts');
      const thread = threadTs === null ? '' : `?thread_ts=${threadTs}&cid=${channelId}`;
      return verified(`https://${config.slackWorkspaceDomain}/archives/${channelId}/p${ts.replace('.', '')}${thread}`);
    },
    pullRequest(number) {
      positive(number, 'PR number');
      return verified(`${repoBase}/pull/${number}`);
    },
    pullRequestFiles(number) {
      positive(number, 'PR number');
      return verified(`${repoBase}/pull/${number}/files`);
    },
    fileAtCommit(path, sha, lines) {
      const segments = path.split('/');
      check(path.length > 0 && segments.every((s) => s !== '' && s !== '.' && s !== '..'), 'repository path');
      check(GIT_SHA.test(sha), 'commit SHA');
      let anchor = '';
      if (lines) {
        positive(lines.start, 'line number');
        positive(lines.end, 'line number');
        check(lines.start <= lines.end, 'line range');
        anchor = lines.start === lines.end ? `#L${lines.start}` : `#L${lines.start}-L${lines.end}`;
      }
      return verified(`${repoBase}/blob/${sha}/${segments.map(encodeURIComponent).join('/')}${anchor}`);
    },
    issue(number) {
      positive(number, 'issue number');
      return verified(`${repoBase}/issues/${number}`);
    },
  };
}
