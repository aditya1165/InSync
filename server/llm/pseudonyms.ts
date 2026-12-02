// Per-thread pseudonyms (design §7, PC §4.6, NFR-PR-04): Slack authors become M1, M2, … within one
// thread; the server keeps the mapping. Authors are numbered first, in message order (so the root's
// author is always M1 and a new reaction never renumbers an author), then mentioned users and
// reactors in order of appearance. Deterministic for a given thread, so request keys are too.

export interface PseudonymSubject {
  readonly user: string;
  readonly text: string;
  readonly reactions: ReadonlyArray<{ readonly users: readonly string[] }>;
}

export interface ThreadPseudonyms {
  /** The pseudonym of a user who appears in the thread; throws for anyone else. */
  pseudonymOf(userId: string): string;
  /** Pseudonym → Slack user ID, in assignment order. */
  readonly mapping: ReadonlyMap<string, string>;
}

/** `<@U…>` or `<@U…|label>`; the label (a display name) is dropped with the ID. */
const MENTION = /<@([UW][A-Z0-9]{2,})(?:\|[^>]*)?>/g;

const mentionedUsers = (text: string) => [...text.matchAll(MENTION)].map((m) => m[1]!);

export function assignThreadPseudonyms(messages: readonly PseudonymSubject[]): ThreadPseudonyms {
  const byUser = new Map<string, string>();
  const mapping = new Map<string, string>();
  const add = (userId: string) => {
    if (byUser.has(userId)) return;
    const pseudonym = `M${byUser.size + 1}`;
    byUser.set(userId, pseudonym);
    mapping.set(pseudonym, userId);
  };
  for (const m of messages) add(m.user);
  for (const m of messages) {
    for (const userId of mentionedUsers(m.text)) add(userId);
    for (const r of m.reactions) for (const userId of r.users) add(userId);
  }
  return {
    mapping,
    pseudonymOf(userId) {
      const pseudonym = byUser.get(userId);
      if (pseudonym === undefined) throw new Error('pseudonymOf: user is not part of this thread');
      return pseudonym;
    },
  };
}

export function replaceMentions(text: string, pseudonymOf: (userId: string) => string): string {
  return text.replace(MENTION, (_m, userId: string) => `<@${pseudonymOf(userId)}>`);
}
