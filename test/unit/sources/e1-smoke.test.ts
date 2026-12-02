import { describe, expect, it, vi } from 'vitest';
import { WebAPIRateLimitedError } from '@slack/web-api';
import { slackSmoke, type SlackReader, type SmokeInput } from '../../../scripts/e1-slack-smoke.ts';

const input: SmokeInput = { channel: 'C000001', workspace: 'example.slack.com', step: 'thread', rootTs: '1764061200.000000' };

function reader(channelName = 'caac-e1') {
  return {
    conversations: {
      info: vi.fn(async () => ({ ok: true, channel: { name: channelName } })),
      history: vi.fn(async () => ({ ok: true, messages: [{ text: 'private canary' }] })),
      replies: vi.fn(async () => ({ ok: true, messages: [{ ts: input.rootTs!, user: 'U001', text: 'E-1 check: this is a root message.' }] })),
    },
    chat: { getPermalink: vi.fn(async () => ({ ok: true, permalink: 'https://example.slack.com/archives/C000001/p1764061200000000' })) },
    users: { info: vi.fn(async () => ({ ok: true, user: { id: 'U001' } })) },
  } satisfies SlackReader;
}

describe('E-1 Slack smoke', () => {
  it('refuses a non-scratch channel before reading history or replies', async () => {
    const client = reader('customer-team');
    await expect(slackSmoke(client, input)).rejects.toThrow('only reads');
    expect(client.conversations.history).not.toHaveBeenCalled();
    expect(client.conversations.replies).not.toHaveBeenCalled();
  });
  it('requires the second scratch channel only for the access-loss check', async () => {
    const client = reader('caac-e1-left');
    await expect(slackSmoke(client, { ...input, step: 'departed' })).rejects.toThrow('distinct');
    await expect(slackSmoke(client, { ...input, step: 'departed', departed: input.channel })).rejects.toThrow('distinct');
    expect(client.conversations.history).not.toHaveBeenCalled();
    expect(await slackSmoke(client, { ...input, step: 'departed', departed: 'C000002' })).toMatchObject({ history: { ok: true } });
    expect(client.conversations.history).toHaveBeenCalledExactlyOnceWith({ channel: 'C000002', limit: 1 });
  });
  it('reports a departed channel lookup failure without reading channel history', async () => {
    const client = reader('caac-e1-left');
    client.conversations.info.mockRejectedValueOnce(new Error('Lookup failed'));
    const result = await slackSmoke(client, { ...input, step: 'departed', departed: 'C000002' });
    expect(result).toEqual({ step: 'departed', info: { ok: false, error: 'transport_error' } });
    expect(client.conversations.history).not.toHaveBeenCalled();
  });
  it('reports only scripted text and calls only the five allowed methods', async () => {
    const client = reader();
    const result = await slackSmoke(client, input);
    expect(result).toMatchObject({ permalink: { ok: true, matchesExpected: true } });
    expect(JSON.stringify(result)).toContain('E-1 check: this is a root message.');
    expect(JSON.stringify(result)).not.toContain('private canary');
    expect(client.conversations.history).toHaveBeenCalledExactlyOnceWith({ channel: input.channel, limit: 15 });
    expect(client.users.info).toHaveBeenCalledExactlyOnceWith({ user: 'U001' });
  });
  it('recognizes the scripted edit inside Slack code formatting without exposing other message text', async () => {
    const client = reader();
    client.conversations.replies.mockResolvedValueOnce({ ok: true, messages: [
      { ts: input.rootTs!, user: 'U001', text: '`E-1 check: this is a root message.` (edited)' },
      { ts: '1764061201.000000', user: 'U002', text: '`private formatted canary`' },
    ] });
    const result = await slackSmoke(client, input);
    expect(result).toMatchObject({ replies: { messages: [
      { scriptedText: 'E-1 check: this is a root message. (edited)' },
      { user: 'U002' },
    ] } });
    expect(JSON.stringify(result)).not.toContain('private formatted canary');
  });
  it('describes differences in the Slack permalink without printing query values', async () => {
    const client = reader();
    client.chat.getPermalink.mockResolvedValueOnce({
      ok: true,
      permalink: 'https://example.slack.com/archives/C000001/p1764061200000000?thread_ts=1764061200.000000&cid=C000001&key=private-value',
    });
    const result = await slackSmoke(client, input);
    expect(result).toMatchObject({ permalink: {
      ok: true, matchesExpected: false, sameOrigin: true, sameMessagePath: true,
      threadTimestampMatchesRoot: true, channelParameterMatches: true, otherQueryParameterCount: 1, hasFragment: false,
    } });
    expect(JSON.stringify(result)).not.toContain('private-value');
  });
  it('matches the threaded root permalink observed in the sandbox', async () => {
    const client = reader();
    client.chat.getPermalink.mockResolvedValueOnce({
      ok: true,
      permalink: 'https://example.slack.com/archives/C000001/p1764061200000000?thread_ts=1764061200.000000&cid=C000001',
    });
    expect(await slackSmoke(client, input)).toMatchObject({ permalink: { ok: true, matchesExpected: true, format: 'threaded_root' } });
  });
  it('makes at most 30 reads and records Retry-After at the first 429', async () => {
    const client = reader();
    expect(await slackSmoke(client, { ...input, step: 'rate' })).toEqual({ step: 'rate', attempts: 30, ok: true });
    expect(client.conversations.replies).toHaveBeenCalledTimes(30);
    client.conversations.replies.mockClear().mockImplementationOnce(async () => { throw new WebAPIRateLimitedError(42); });
    expect(await slackSmoke(client, { ...input, step: 'rate' })).toMatchObject({ step: 'rate', status: 429, attempt: 1, retryAfter: 42 });
    expect(client.conversations.replies).toHaveBeenCalledTimes(1);
  });
});
