// Error mapping (plan §8 step 6; §14.75 unit half; X7, X9).
import { describe, expect, it } from 'vitest';
import {
  classifySourceError,
  githubErrorFromHttpStatus,
  PAGE_CAP_CODE,
  slackError,
  slackErrorFromHttpStatus,
  slackErrorKind,
} from '../../../server/sources/errors.ts';
import { NOT_WHITELISTED_CODE, SourceGuardError } from '../../../server/sources/guards.ts';
import { GitHubSourceError, SlackSourceError } from '../../../server/sources/ports.ts';

describe('Slack error taxonomy', () => {
  it.each(['thread_not_found', 'message_not_found'])('%s is a deletion (positive evidence, X9)', (code) => {
    expect(slackErrorKind(code)).toBe('deleted');
    expect(classifySourceError(slackError(code))).toEqual({ outcome: 'deleted', port: 'slack', kind: 'deleted', code });
  });

  it.each(['channel_not_found', 'not_in_channel', 'missing_scope', 'invalid_auth', 'token_revoked', NOT_WHITELISTED_CODE])(
    '%s is a channel or access failure, never a deletion (X7)',
    (code) => {
      expect(slackErrorKind(code)).toBe('channel_or_access');
      expect(classifySourceError(slackError(code))).toEqual({ outcome: 'failed', port: 'slack', kind: 'channel_or_access', code });
    },
  );

  it.each(['ratelimited', 'internal_error', 'service_unavailable', 'request_timeout', 'ETIMEDOUT', 'ECONNRESET'])('%s is a transient failure', (code) => {
    expect(slackErrorKind(code)).toBe('transient');
    expect(classifySourceError(slackError(code))?.outcome).toBe('failed');
  });

  it('an HTTP 429 is a transient failure; a 5xx too', () => {
    const e429 = slackErrorFromHttpStatus(429);
    expect(e429).toBeInstanceOf(SlackSourceError);
    expect(e429.kind).toBe('transient');
    expect(classifySourceError(e429)?.outcome).toBe('failed');
    expect(slackErrorFromHttpStatus(503).kind).toBe('transient');
  });

  it('an unknown code is a failure, never a deletion', () => {
    expect(slackErrorKind('something_new')).toBe('transient');
    expect(classifySourceError(slackError('something_new'))?.outcome).toBe('failed');
  });

  it('the page cap is its own outcome (Partial upstream)', () => {
    expect(slackErrorKind(PAGE_CAP_CODE)).toBe('page_cap');
    expect(classifySourceError(slackError(PAGE_CAP_CODE))).toEqual({ outcome: 'page_cap', port: 'slack', kind: 'page_cap', code: PAGE_CAP_CODE });
  });

  it('keeps the provider code verbatim on the error', () => {
    const error = slackError('not_in_channel');
    expect(error.code).toBe('not_in_channel');
    expect(error.kind).toBe('channel_or_access');
  });
});

describe('GitHub error mapping', () => {
  it.each([
    [404, undefined, 'not_found'],
    [401, undefined, 'auth'],
    [403, undefined, 'auth'],
    [403, 5, 'auth'],
    [403, 0, 'rate_limited'],
    [429, undefined, 'rate_limited'],
    [500, undefined, 'transient'],
    [502, undefined, 'transient'],
  ] as const)('HTTP %i (rate limit remaining %s) → %s', (status, remaining, kind) => {
    const error = githubErrorFromHttpStatus(status, { rateLimitRemaining: remaining ?? null });
    expect(error).toBeInstanceOf(GitHubSourceError);
    expect(error.kind).toBe(kind);
    expect(error.code).toBe(String(status));
  });

  it('every GitHub error is a failure', () => {
    expect(classifySourceError(new GitHubSourceError('not_found', '404'))).toEqual({ outcome: 'failed', port: 'github', kind: 'not_found', code: '404' });
    expect(classifySourceError(new GitHubSourceError('page_cap', PAGE_CAP_CODE))?.outcome).toBe('page_cap');
  });
});

describe('classifySourceError', () => {
  it('returns null for errors that are not source failures, so callers rethrow them', () => {
    expect(classifySourceError(new Error('bug'))).toBeNull();
    expect(classifySourceError(new SourceGuardError('outside_window', 'refused'))).toBeNull();
    expect(classifySourceError('a string')).toBeNull();
  });
});
