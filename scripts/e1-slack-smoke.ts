import { WebClient, WebAPIPlatformError, WebAPIRateLimitedError } from '@slack/web-api';
import { createUrlBuilders } from '../server/sources/urls.ts';

export type SlackReader = {
  conversations: Pick<WebClient['conversations'], 'info' | 'history' | 'replies'>;
  chat: Pick<WebClient['chat'], 'getPermalink'>;
  users: Pick<WebClient['users'], 'info'>;
};

export interface SmokeInput {
  channel: string;
  departed?: string;
  workspace: string;
  step: 'thread' | 'departed' | 'rate';
  rootTs: string | null;
}

const scripted = new Set([
  'E-1 check: this is a root message.',
  'E-1 check: this is a root message. (edited)',
  'E-1 check: this is a reply.',
  'E-1 check: reply-deletion thread.',
  'E-1 check: lone root.',
  'delete me',
  'This message was deleted',
]);

function summarize(message: NonNullable<Awaited<ReturnType<SlackReader['conversations']['history']>>['messages']>[number]) {
  // Slack stores inline code formatting as backticks. Only emit text that matches the script after removing that formatting.
  const text = message.text?.replaceAll('`', '').trim();
  return {
    ts: message.ts, user: message.user, edited: message.edited ? { ts: message.edited.ts, user: message.edited.user } : null,
    subtype: message.subtype, replyCount: message.reply_count,
    reactions: message.reactions?.map(({ name, users, count }) => ({ name, users, count })),
    ...(text && scripted.has(text) ? { scriptedText: text } : {}),
  };
}

function comparePermalink(actual: string | undefined, expected: string, threaded: string, channel: string, rootTs: string) {
  if (actual === expected) return { ok: true, matchesExpected: true };
  if (actual === threaded) return { ok: true, matchesExpected: true, format: 'threaded_root' };
  const link = actual ? URL.parse(actual) : null;
  if (!link) return { ok: true, matchesExpected: false, validUrl: false };
  const expectedLink = new URL(expected);
  const thread = link.searchParams.get('thread_ts');
  const channelParam = link.searchParams.get('cid');
  return {
    ok: true,
    matchesExpected: false,
    sameOrigin: link.origin === expectedLink.origin && !link.username && !link.password,
    sameMessagePath: link.pathname === expectedLink.pathname,
    threadTimestampMatchesRoot: thread === null ? null : thread === rootTs,
    channelParameterMatches: channelParam === null ? null : channelParam === channel,
    otherQueryParameterCount: [...link.searchParams.keys()].filter((key) => key !== 'thread_ts' && key !== 'cid').length,
    hasFragment: link.hash !== '',
  };
}

async function read<T>(request: () => Promise<T>) {
  try {
    return { ok: true as const, data: await request() };
  } catch (error) {
    if (error instanceof WebAPIRateLimitedError) return { ok: false as const, status: 429, error: error.code, retryAfter: error.retryAfter };
    if (error instanceof WebAPIPlatformError) return { ok: false as const, error: error.data.error };
    return { ok: false as const, error: 'transport_error' };
  }
}

export async function slackSmoke(client: SlackReader, { step, channel, departed, rootTs, workspace }: SmokeInput) {
  const validChannel = /^C[A-Z0-9]{2,}$/;
  if (!validChannel.test(channel)) throw new Error('Configure the public #caac-e1 channel ID.');
  if (step === 'departed') {
    if (!departed || !validChannel.test(departed) || channel === departed) throw new Error('Configure a distinct public #caac-e1-left channel ID.');
    const info = await read(() => client.conversations.info({ channel: departed }));
    if (!info.ok) return { step, info };
    if (info.data.channel?.name !== 'caac-e1-left') throw new Error('The departed channel must be #caac-e1-left.');
    const history = await read(() => client.conversations.history({ channel: departed, limit: 1 }));
    return { step, history: history.ok ? { ok: true, messageCount: history.data.messages?.length ?? 0 } : history };
  }
  if (!rootTs || !/^\d{10}\.\d{6}$/.test(rootTs)) throw new Error('Supply the scripted root timestamp.');
  const urls = createUrlBuilders({ slackWorkspaceDomain: workspace, githubOwner: 'unused', githubRepo: 'unused' });
  const info = await read(() => client.conversations.info({ channel }));
  if (!info.ok) return { step, info };
  if (info.data.channel?.name !== 'caac-e1') throw new Error('The probe only reads #caac-e1.');
  const getReplies = () => read(() => client.conversations.replies({ channel, ts: rootTs!, limit: 15 }));
  if (step === 'rate') {
    for (let attempt = 1; attempt <= 30; attempt++) {
      const result = await getReplies();
      if (!result.ok) return { step, attempt, ...result };
    }
    return { step, attempts: 30, ok: true };
  }
  const history = await read(() => client.conversations.history({ channel, limit: 15 }));
  const replies = await getReplies();
  const link = await read(() => client.chat.getPermalink({ channel, message_ts: rootTs! }));
  const user = replies.ok ? replies.data.messages?.[0]?.user : undefined;
  const author = user ? await read(() => client.users.info({ user })) : null;
  return {
    step,
    history: history.ok ? { ok: true, hasMore: history.data.has_more, messages: history.data.messages?.map(summarize) } : history,
    replies: replies.ok ? { ok: true, hasMore: replies.data.has_more, messages: replies.data.messages?.map(summarize) } : replies,
    permalink: link.ok ? comparePermalink(
      link.data.permalink, urls.slackPermalink(channel, rootTs), urls.slackPermalink(channel, rootTs, rootTs), channel, rootTs,
    ) : link,
    author: author?.ok ? { id: author.data.user?.id, bot: author.data.user?.is_bot } : author,
  };
}

if (import.meta.main) {
  const [step, rootTs = null] = process.argv.slice(2);
  const token = process.env.E1_SLACK_TOKEN;
  if ((step !== 'thread' && step !== 'departed' && step !== 'rate') || !token) {
    process.stderr.write('Set E1_SLACK_TOKEN and E1_CHANNEL. Set E1_WORKSPACE for thread or rate, and E1_DEPARTED_CHANNEL for departed.\n');
    process.exitCode = 1;
  } else {
    const client = new WebClient(token, { rejectRateLimitedCalls: true, retryConfig: { retries: 0 } });
    try {
      const result = await slackSmoke(client, { step, rootTs, channel: process.env.E1_CHANNEL ?? '', departed: process.env.E1_DEPARTED_CHANNEL, workspace: process.env.E1_WORKSPACE ?? '' });
      process.stdout.write(JSON.stringify(result, null, 2) + '\n');
    } catch (error) {
      process.stderr.write((error instanceof Error ? error.message : 'Slack smoke check failed.') + '\n');
      process.exitCode = 1;
    }
  }
}
