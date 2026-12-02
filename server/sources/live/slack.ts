import { LogLevel, WebAPIHTTPError, WebAPIPlatformError, WebAPIRateLimitedError, WebAPIRequestError, WebClient } from '@slack/web-api';
import { z } from 'zod';
import { slackError, slackErrorFromHttpStatus } from '../errors.ts';
import { guardSlackPort, type Whitelist } from '../guards.ts';
import type { SlackMessage, SlackPage, SlackPort } from '../ports.ts';
import { compareSlackTs, previousSlackTs } from '../slackTime.ts';

type SlackReads = Pick<WebClient['conversations'], 'history' | 'replies' | 'info'>;

interface LiveSlackOptions {
  token: string;
  whitelist: Whitelist;
  pageSize: number;
  concurrency: number;
  client?: SlackReads;
}

const timestamp = z.string().regex(/^\d{10}\.\d{6}$/);
const message = z.object({
  ts: timestamp,
  user: z.string().optional(),
  bot_id: z.string().optional(),
  text: z.string().optional(),
  edited: z.object({ ts: timestamp }).optional(),
  thread_ts: timestamp.optional(),
  reply_count: z.int().nonnegative().optional(),
  latest_reply: timestamp.optional(),
  reactions: z.array(z.object({ name: z.string().min(1), users: z.array(z.string()).optional() })).optional(),
  subtype: z.string().optional(),
});
const responsePage = z.object({
  messages: z.array(message),
  has_more: z.boolean().optional(),
  response_metadata: z.object({ next_cursor: z.string().optional() }).optional(),
});
const empty: SlackPage = { messages: [], nextCursor: null };

function parsePage(response: unknown) {
  const parsed = responsePage.safeParse(response);
  if (!parsed.success) throw slackError('invalid_response');
  return parsed.data;
}

function toSlackMessage(raw: z.infer<typeof message>): SlackMessage {
  return {
    ts: raw.ts, user: raw.user ?? raw.bot_id ?? '', text: raw.text ?? '',
    editedTs: raw.edited?.ts ?? null, threadTs: raw.thread_ts ?? null,
    replyCount: raw.reply_count ?? 0, latestReply: raw.latest_reply ?? null,
    reactions: (raw.reactions ?? []).map(({ name, users }) => ({ name, users: users ?? [] })),
    subtype: raw.subtype ?? null,
  };
}

function toSlackPage(response: unknown, cursor: string | null): SlackPage {
  const { messages, has_more, response_metadata } = parsePage(response);
  const nextCursor = response_metadata?.next_cursor?.trim() || null;
  if ((nextCursor === null && has_more) || (nextCursor !== null && nextCursor === cursor)) {
    throw slackError('invalid_pagination');
  }
  return { messages: messages.map(toSlackMessage), nextCursor };
}

async function read<T extends { ok: boolean; error?: string }>(request: () => Promise<T>): Promise<T> {
  let result: T;
  try {
    result = await request();
  } catch (error) {
    if (error instanceof WebAPIPlatformError) throw slackError(error.data.error);
    if (error instanceof WebAPIRateLimitedError) throw slackErrorFromHttpStatus(429);
    if (error instanceof WebAPIHTTPError) throw slackErrorFromHttpStatus(error.statusCode);
    if (error instanceof WebAPIRequestError) throw slackError(error.code);
    throw slackError('transport_error');
  }
  if (!result.ok) throw slackError(result.error ?? 'invalid_response');
  return result;
}

/** Reads only allowlisted channels. The API supplies time bounds even when a run resumes pagination. */
export function createLiveSlackPort(options: LiveSlackOptions): SlackPort {
  const limit = Math.min(z.int().positive().parse(options.pageSize), 200);
  const client = options.client ?? new WebClient(options.token, {
    timeout: 8_000, maxRequestConcurrency: options.concurrency,
    retryConfig: { retries: 0 }, rejectRateLimitedCalls: true,
    logger: {
      debug() {}, info() {}, warn() {}, error() {},
      getLevel: () => LogLevel.ERROR, setLevel() {}, setName() {},
    },
  }).conversations;

  return guardSlackPort({
    async readHistory(channel, { oldest, latest }, cursor) {
      timestamp.parse(oldest);
      timestamp.parse(latest);
      if (compareSlackTs(oldest, latest) > 0) return empty;
      const response = await read(() => client.history({ channel, oldest, latest, inclusive: true, limit, ...(cursor === null ? {} : { cursor }) }));
      const page = toSlackPage(response, cursor);
      return {
        ...page,
        messages: page.messages.filter((item) => (item.threadTs === null || item.threadTs === item.ts)
          && compareSlackTs(item.ts, oldest) >= 0 && compareSlackTs(item.ts, latest) <= 0),
      };
    },
    async readThread(channel, ts, cursor, window) {
      timestamp.parse(ts);
      const args = { channel, ts, limit, ...(cursor === null ? {} : { cursor }) };
      if (!window) return toSlackPage(await read(() => client.replies(args)), cursor);
      timestamp.parse(window.since);
      timestamp.parse(window.before);
      if (compareSlackTs(ts, window.before) >= 0) return empty;

      const latest = previousSlackTs(window.before);
      const { since } = window;
      const olderRoot = compareSlackTs(ts, since) < 0;
      let root: SlackMessage | undefined;
      if (olderRoot && cursor === null) {
        const response = await read(() => client.replies({ channel, ts, oldest: ts, latest: ts, inclusive: true, limit: 1 }));
        const original = parsePage(response).messages.find((item) => item.ts === ts);
        if (!original) throw slackError('invalid_response');
        root = toSlackMessage(original);
      }
      if (compareSlackTs(since, latest) > 0) return { messages: root ? [root] : [], nextCursor: null };
      const response = await read(() => client.replies({ ...args, oldest: since, latest, inclusive: true }));
      const page = toSlackPage(response, cursor);
      const replies = page.messages.filter((item) => compareSlackTs(item.ts, since) >= 0 && compareSlackTs(item.ts, latest) <= 0);
      return { nextCursor: page.nextCursor, messages: root ? [root, ...replies] : replies };
    },
    async getChannel(channel) {
      const { channel: info } = await read(() => client.info({ channel }));
      if (info?.id !== channel || !info.name) throw slackError('invalid_response');
      return { id: info.id, name: info.name };
    },
  }, options.whitelist);
}
