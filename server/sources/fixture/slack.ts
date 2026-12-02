// The fixture Slack adapter (plan §8 step 2): channel history with oldest/latest bounds, **both inclusive**
// (what conversations.history gives with `inclusive=true`), newest first, cursors and a configurable page
// size; whole threads (root, then replies oldest first) read by any ts in the thread, as
// conversations.replies does, with reactions and edits; deletions and channel errors observed in E-1.
// Every call goes through the fixture gate (faults, barriers, counters,
// latency). A cursor carries the last ts returned, so a mutation between pages neither duplicates nor
// skips a message.
import { slackError } from '../errors.ts';
import { SlackSourceError, type SlackMessage, type SlackPage, type SlackPort } from '../ports.ts';
import { assertSlackTs, compareSlackTs } from '../slackTime.ts';
import type { FaultError } from './control.ts';
import type { FixtureGate } from './gate.ts';
import type { FixtureWorld } from './world.ts';

/** A fixture-only code: a ts timed after the clock. Unknown to the taxonomy, so a failure, never a deletion. */
export const NOT_YET_POSTED_CODE = 'fixture_not_yet_posted';

export interface FixtureSlackOptions {
  /** limits.slack.historyPageSize. */
  readonly historyPageSize: number;
  /** Replies page size; defaults to the history page size. */
  readonly threadPageSize?: number;
}

const toError = (fault: FaultError): Error =>
  fault.port === 'slack' ? new SlackSourceError(fault.kind, fault.code) : new Error(`a ${fault.port} fault on the Slack port`);

/** An opaque cursor: the ts of the last message returned. */
const CURSOR = /^fx2:(\d{10}\.\d{6})$/;

/** One page of `all` (ordered newest first, or oldest first), strictly after the cursor's ts in that order. */
function page(all: readonly SlackMessage[], cursor: string | null, size: number, order: 'newest_first' | 'oldest_first'): SlackPage {
  let rest = all;
  if (cursor !== null) {
    const match = CURSOR.exec(cursor);
    if (!match?.[1]) throw new TypeError(`fixture Slack: invalid cursor ${cursor}`);
    const last = match[1];
    rest = all.filter((m) => (order === 'newest_first' ? compareSlackTs(m.ts, last) < 0 : compareSlackTs(m.ts, last) > 0));
  }
  const messages = rest.slice(0, size);
  const lastTs = messages.at(-1)?.ts;
  return { messages, nextCursor: rest.length > size && lastTs ? `fx2:${lastTs}` : null };
}

export function createFixtureSlackPort(world: FixtureWorld, gate: FixtureGate, options: FixtureSlackOptions): SlackPort {
  const historySize = options.historyPageSize;
  const threadSize = options.threadPageSize ?? historySize;
  if (!(historySize > 0 && threadSize > 0)) throw new RangeError('fixture Slack: page sizes must be positive');

  return {
    readHistory(channelId, window, cursor) {
      return gate.run(
        { port: 'slack', method: 'readHistory', channelId },
        () => {
          assertSlackTs(window.oldest);
          assertSlackTs(window.latest);
          const roots = world.slack.roots(channelId);
          if (roots === null) throw slackError('channel_not_found');
          const inRange = roots.filter((m) => compareSlackTs(m.ts, window.oldest) >= 0 && compareSlackTs(m.ts, window.latest) <= 0);
          return page(inRange, cursor, historySize, 'newest_first');
        },
        toError,
      );
    },
    readThread(channelId, rootTs, cursor, window) {
      return gate.run(
        { port: 'slack', method: 'readThread', channelId, rootTs },
        () => {
          const thread = world.slack.thread(channelId, rootTs);
          if (thread.kind === 'not_yet_posted') throw slackError(NOT_YET_POSTED_CODE, `fixture Slack: ${rootTs} is timed after the clock`);
          if (thread.kind !== 'ok') throw slackError(thread.kind);
          if (!window) return page(thread.messages, cursor, threadSize, 'oldest_first');
          assertSlackTs(window.since);
          assertSlackTs(window.before);
          const messages = thread.messages.filter((message, index) =>
            compareSlackTs(message.ts, window.before) < 0 && (index === 0 || compareSlackTs(message.ts, window.since) >= 0),
          );
          return page(messages, cursor, threadSize, 'oldest_first');
        },
        toError,
      );
    },
    getChannel(channelId) {
      return gate.run(
        { port: 'slack', method: 'getChannel', channelId },
        () => {
          const channel = world.slack.channel(channelId);
          if (channel === null) throw slackError('channel_not_found');
          return channel;
        },
        toError,
      );
    },
  };
}
