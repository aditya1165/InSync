// extract_decisions input (plan §10 step 1; PC §4.6, design §7): one thread, minimized to message IDs,
// per-thread pseudonymous authors, text and reactions (NFR-CO-02). Message IDs are request-local
// (m1, m2… in thread order) and the thread is t1; see inputs/types.ts for why.
import type { LlmInput } from '#shared/llm/schemas.ts';
import { assignThreadPseudonyms, replaceMentions } from '../pseudonyms.ts';
import type { AliasTarget, BuiltInput } from './types.ts';

/** Structurally a subset of sources/ports.ts SlackMessage, so the pipeline can pass a read page as is. */
export interface ThreadMessageSource {
  readonly ts: string;
  readonly user: string;
  readonly text: string;
  readonly reactions: ReadonlyArray<{ readonly name: string; readonly users: readonly string[] }>;
}

export interface ThreadSource {
  /** messages[0] is the root; replies follow in thread order. */
  readonly messages: readonly ThreadMessageSource[];
}

const THREAD_ALIAS = 't1';

export function buildExtractDecisionsInput(thread: ThreadSource): BuiltInput<'extract_decisions'> {
  const [root] = thread.messages;
  if (root === undefined) throw new RangeError('extract_decisions: a thread has at least its root message');
  const pseudonyms = assignThreadPseudonyms(thread.messages);
  const aliases = new Map<string, AliasTarget>([[THREAD_ALIAS, { kind: 'thread', rootTs: root.ts }]]);
  const rootAlias = 'm1';

  const messages = thread.messages.map((m, i) => {
    const id = `m${i + 1}`;
    aliases.set(id, { kind: 'message', ts: m.ts, decisionId: null });
    return {
      id,
      author: pseudonyms.pseudonymOf(m.user),
      text: replaceMentions(m.text, (u) => pseudonyms.pseudonymOf(u)),
      // Slack threads are flat: every reply answers the root.
      reply_to: i === 0 ? null : rootAlias,
      reactions: m.reactions.map((r) => ({ name: r.name, authors: r.users.map((u) => pseudonyms.pseudonymOf(u)) })),
    };
  });

  const input: LlmInput<'extract_decisions'> = { thread: { thread_id: THREAD_ALIAS, messages } };
  return { task: 'extract_decisions', input, aliases, pseudonyms: pseudonyms.mapping };
}
