// The Slack port contract (plan §8 step 9): what every SlackPort adapter must do, whatever its backing.
// The fixture adapter runs it now; the live adapter runs it in Increment 2 against the sandbox, given a
// subject that names known content there. Deletion and channel-error expectations follow E-1 (plan §7.2).
import { describe, expect, it } from 'vitest';
import { SlackSourceError, type SlackPort } from '../../../../server/sources/ports.ts';

export interface SlackContractSubject {
  readonly port: SlackPort;
  /** A readable channel and a history range in it holding at least `minRoots` roots. */
  readonly channel: { readonly id: string; readonly name: string; readonly range: { readonly oldest: string; readonly latest: string }; readonly minRoots: number };
  /** A thread there with replies; `reactedTs` is a message of it with at least one reaction. */
  readonly thread: { readonly rootTs: string; readonly replyCount: number; readonly reactedTs: string };
  /** A message there edited after posting. */
  readonly edited: { readonly rootTs: string; readonly ts: string };
  /** A lone root that was deleted. */
  readonly deletedLoneRootTs: string;
  /** A thread there from which `replyTs` was deleted. */
  readonly deletedReply: { readonly rootTs: string; readonly replyTs: string };
  /** A channel the adapter can't read (gone, or the bot was removed). */
  readonly unreadableChannelId: string;
}

const TS = /^\d{10}\.\d{6}$/;

async function readAll(port: SlackPort, read: (cursor: string | null) => ReturnType<SlackPort['readHistory']>) {
  const messages = [];
  let cursor: string | null = null;
  for (let page = 0; page < 1000; page += 1) {
    const result = await read(cursor);
    messages.push(...result.messages);
    cursor = result.nextCursor;
    if (cursor === null) return messages;
  }
  throw new Error(`${String(port)}: more than 1000 pages`);
}

export function describeSlackPortContract(name: string, make: () => SlackContractSubject | Promise<SlackContractSubject>): void {
  describe(`SlackPort contract: ${name}`, () => {
    it('history: roots only, newest first, inside [oldest, latest] (both inclusive), with well-formed messages and no duplicates across pages', async () => {
      const s = await make();
      const messages = await readAll(s.port, (cursor) => s.port.readHistory(s.channel.id, s.channel.range, cursor));
      expect(messages.length).toBeGreaterThanOrEqual(s.channel.minRoots);
      expect(new Set(messages.map((m) => m.ts)).size).toBe(messages.length);
      for (const [i, m] of messages.entries()) {
        expect(m.ts).toMatch(TS);
        expect(m.threadTs === null || m.threadTs === m.ts).toBe(true);
        expect(m.ts >= s.channel.range.oldest && m.ts <= s.channel.range.latest).toBe(true);
        if (i > 0) expect(m.ts < (messages[i - 1]?.ts ?? '')).toBe(true);
        expect(m.replyCount).toBeGreaterThanOrEqual(0);
        if (m.replyCount > 0) expect(m.latestReply ?? '').toMatch(TS);
      }
    });

    it('history: both bounds are inclusive (a one-ts range returns that root); a reversed range is empty', async () => {
      const s = await make();
      const [root] = (await s.port.readHistory(s.channel.id, s.channel.range, null)).messages;
      if (!root) throw new Error('no root in range');
      const exact = await s.port.readHistory(s.channel.id, { oldest: root.ts, latest: root.ts }, null);
      expect(exact.messages.map((m) => m.ts)).toEqual([root.ts]);
      const reversed = await s.port.readHistory(s.channel.id, { oldest: s.channel.range.latest, latest: s.channel.range.oldest }, null);
      expect(reversed).toEqual({ messages: [], nextCursor: null });
    });

    it('thread: a reply ts reads the whole thread, as conversations.replies does', async () => {
      const s = await make();
      const whole = await readAll(s.port, (cursor) => s.port.readThread(s.channel.id, s.thread.rootTs, cursor));
      const reply = whole[1];
      if (!reply) throw new Error('no reply');
      const viaReply = await readAll(s.port, (cursor) => s.port.readThread(s.channel.id, reply.ts, cursor));
      expect(viaReply.map((m) => m.ts)).toEqual(whole.map((m) => m.ts));
    });

    it('thread: a bounded run excludes replies at and beyond its upper bound before paging', async () => {
      const s = await make();
      const full = await readAll(s.port, (cursor) => s.port.readThread(s.channel.id, s.thread.rootTs, cursor));
      const upper = full[1]!.ts;
      const window = await readAll(s.port, (cursor) => s.port.readThread(s.channel.id, s.thread.rootTs, cursor, { since: s.thread.rootTs, before: upper }));
      expect(window.map((m) => m.ts)).toEqual([s.thread.rootTs]);
    });

    it('thread: the root first, then every reply oldest first, consistent with the root counts', async () => {
      const s = await make();
      const messages = await readAll(s.port, (cursor) => s.port.readThread(s.channel.id, s.thread.rootTs, cursor));
      const [root, ...replies] = messages;
      expect(root?.ts).toBe(s.thread.rootTs);
      expect(replies).toHaveLength(s.thread.replyCount);
      expect(root?.replyCount).toBe(s.thread.replyCount);
      expect(root?.latestReply).toBe(replies.at(-1)?.ts);
      for (const [i, reply] of replies.entries()) {
        expect(reply.threadTs).toBe(s.thread.rootTs);
        expect(reply.ts > (i === 0 ? s.thread.rootTs : (replies[i - 1]?.ts ?? ''))).toBe(true);
      }
      const reacted = messages.find((m) => m.ts === s.thread.reactedTs);
      expect(reacted?.reactions.length).toBeGreaterThan(0);
      for (const reaction of reacted?.reactions ?? []) {
        expect(reaction.name).not.toBe('');
        expect(reaction.users.length).toBeGreaterThan(0);
      }
    });

    it('an edited message keeps its ts and reports the edit (E-1 step 2)', async () => {
      const s = await make();
      const messages = await readAll(s.port, (cursor) => s.port.readThread(s.channel.id, s.edited.rootTs, cursor));
      const edited = messages.find((m) => m.ts === s.edited.ts);
      expect(edited?.editedTs ?? '').toMatch(TS);
    });

    it('a deleted lone root is a deletion (thread-level not found; E-1 step 4)', async () => {
      const s = await make();
      const error = await s.port.readThread(s.channel.id, s.deletedLoneRootTs, null).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(SlackSourceError);
      expect((error as SlackSourceError).kind).toBe('deleted');
    });

    it('a deleted reply is missing from a readable thread (E-1 step 3)', async () => {
      const s = await make();
      const messages = await readAll(s.port, (cursor) => s.port.readThread(s.channel.id, s.deletedReply.rootTs, cursor));
      expect(messages.map((m) => m.ts)).not.toContain(s.deletedReply.replyTs);
    });

    it('an unreadable channel is a channel or access failure, never a deletion (X7; E-1 step 6)', async () => {
      const s = await make();
      const error = await s.port.readHistory(s.unreadableChannelId, s.channel.range, null).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(SlackSourceError);
      expect((error as SlackSourceError).kind).toBe('channel_or_access');
    });

    it('getChannel returns the channel', async () => {
      const s = await make();
      await expect(s.port.getChannel(s.channel.id)).resolves.toEqual({ id: s.channel.id, name: s.channel.name });
    });
  });
}
