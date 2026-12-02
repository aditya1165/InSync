import { WebAPIPlatformError, WebAPIRateLimitedError, type WebClient } from '@slack/web-api';
import { describe, expect, it, vi } from 'vitest';
import { createWhitelist } from '../../../server/sources/guards.ts';
import { createLiveSlackPort } from '../../../server/sources/live/slack.ts';
import { describeSlackPortContract } from './contract/slack-port-contract.ts';

const channel = 'CEXAMPLE';
const unreadable = 'CDEPARTED';
const root = '1700000000.000000';
const reply = '1700000100.000000';
const nextReply = '1700000200.000000';
const otherRoot = '1700000300.000000';
const deletedRoot = '1700000400.000000';
const deletedReply = '1700000500.000000';
const range = { oldest: root, latest: otherRoot };
const parent = { ts: root, text: 'Proposal', user: 'UENGINEER', reply_count: 2, latest_reply: nextReply, reactions: [{ name: '+1', users: ['UDEVELOPER'] }] };
const child = { ts: reply, thread_ts: root, text: 'Looks good', user: 'UDEVELOPER', edited: { ts: nextReply } };
const childTwo = { ts: nextReply, thread_ts: root, text: 'Proceeding', user: 'UENGINEER' };
const lone = { ts: otherRoot, text: 'A different thread', user: 'UENGINEER' };
const channelName = 'engineering';
const whitelist = createWhitelist({
  slack: { workspaceDomain: 'example.slack.com', channels: [{ id: channel, name: channelName, whitelisted: true }, { id: unreadable, name: 'departed', whitelisted: true }] },
  github: { owner: 'example', repo: 'sandbox', defaultBranch: 'main', contractPath: 'contract.yaml' },
});

function syntheticSlack() {
  const history = vi.fn<WebClient['conversations']['history']>(async (args) => {
    if (args.channel === unreadable) throw new WebAPIPlatformError({ ok: false, error: 'not_in_channel' });
    const messages = [lone, parent].filter((item) => item.ts >= args.oldest! && item.ts <= args.latest!);
    return args.cursor ? { ok: true, messages: messages.slice(1) }
      : { ok: true, messages: messages.slice(0, 1), response_metadata: { next_cursor: messages.length > 1 ? 'history-page-2=' : '' } };
  });
  const replies = vi.fn<WebClient['conversations']['replies']>(async (args) => {
    if (args.ts === deletedRoot) throw new WebAPIPlatformError({ ok: false, error: 'thread_not_found' });
    const all = args.ts === otherRoot ? [lone] : [parent, child, childTwo];
    const messages = all.filter((item) => (args.oldest === undefined || item.ts >= args.oldest) && (args.latest === undefined || item.ts <= args.latest));
    return args.cursor ? { ok: true, messages: messages.slice(2) }
      : { ok: true, messages: messages.slice(0, 2), response_metadata: { next_cursor: messages.length > 2 ? 'reply-page-2=' : '' } };
  });
  const info = vi.fn(async () => ({ ok: true, channel: { id: channel, name: channelName } }));
  const client = { history, replies, info };
  return { client, port: createLiveSlackPort({ token: 'test-token', whitelist, pageSize: 2, concurrency: 1, client }) };
}

describeSlackPortContract('live Web API with synthetic responses', () => ({
  port: syntheticSlack().port, channel: { id: channel, name: channelName, range, minRoots: 2 },
  thread: { rootTs: root, replyCount: 2, reactedTs: root },
  edited: { rootTs: root, ts: reply }, deletedLoneRootTs: deletedRoot,
  deletedReply: { rootTs: otherRoot, replyTs: deletedReply }, unreadableChannelId: unreadable,
}));

describe('live Slack adapter', () => {
  it('fetches an older root separately and sends only the bounded replies window to Slack', async () => {
    const { client, port } = syntheticSlack();
    const page = await port.readThread(channel, root, null, { since: reply, before: nextReply });
    expect(page.messages.map(({ ts }) => ts)).toEqual([root, reply]);
    expect(client.replies.mock.calls).toEqual([
      [{ channel, ts: root, oldest: root, latest: root, inclusive: true, limit: 1 }],
      [{ channel, ts: root, oldest: reply, latest: '1700000199.999999', inclusive: true, limit: 2 }],
    ]);
  });

  it('rejects a non-allowlisted channel before reaching the SDK', async () => {
    const { client, port } = syntheticSlack();
    await expect(port.readHistory('CFORBIDDEN', range, null)).rejects.toMatchObject({ kind: 'channel_or_access', code: 'not_whitelisted' });
    expect(client.history).not.toHaveBeenCalled();
  });

  it('preserves a tombstone and treats 429 as a source failure', async () => {
    const { client, port } = syntheticSlack();
    const tombstone = { ...parent, subtype: 'tombstone' };
    client.replies.mockResolvedValueOnce({ ok: true, messages: [tombstone] });
    client.replies.mockRejectedValueOnce(new WebAPIRateLimitedError(60));
    await expect(port.readThread(channel, root, null)).resolves.toMatchObject({
      messages: [{ ts: root, subtype: 'tombstone', reactions: [{ name: '+1', users: ['UDEVELOPER'] }] }],
    });
    await expect(port.readThread(channel, root, null)).rejects.toMatchObject({ kind: 'transient', code: '429' });
  });

  it('flags an incomplete page without a cursor instead of claiming full coverage', async () => {
    const { client, port } = syntheticSlack();
    client.history.mockResolvedValueOnce({ ok: true, messages: [lone], has_more: true });
    await expect(port.readHistory(channel, range, null)).rejects.toMatchObject({ kind: 'transient', code: 'invalid_pagination' });
  });
});
