// What an input builder returns (plan §10 step 1). Every item in an LLM input carries a request-local
// ID (an alias such as m1, d2, e1, c1), never a Slack ts, a DEC-n or a user ID:
// - fixture timestamps are derived from the reset time (shared/fixtures/time.ts), so a ts in the input
//   would change requestKey() at every reset and no hand-written fixture could match it (C11, E-9);
// - minimization (NFR-CO-02): the model needs to tell items apart, not to know their source IDs.
// The server keeps the aliases and the per-thread pseudonyms; the pipeline maps a validated output
// back to source IDs with them.
import type { LlmTask } from '#shared/enums.ts';
import type { LlmInput } from '#shared/llm/schemas.ts';

/** What a request-local ID stands for. */
export type AliasTarget =
  | { readonly kind: 'thread'; readonly rootTs: string }
  /** A Slack message; `decisionId` is set for judge_link's quoted messages. */
  | { readonly kind: 'message'; readonly ts: string; readonly decisionId: string | null }
  | { readonly kind: 'pr'; readonly number: number }
  | { readonly kind: 'decision'; readonly decisionId: string }
  /** An item the caller identified with its own `ref`. */
  | { readonly kind: 'changed_element' | 'citation' | 'uncertain_read' | 'hunk'; readonly ref: string };

export interface BuiltInput<T extends LlmTask> {
  readonly task: T;
  /** Pseudonymized but not yet redacted: the gateway redacts every string before keying and sending. */
  readonly input: LlmInput<T>;
  readonly aliases: ReadonlyMap<string, AliasTarget>;
  /** Per-thread pseudonym (M1, M2…) → Slack user ID. Kept on the server, never sent. Empty except for extract_decisions. */
  readonly pseudonyms: ReadonlyMap<string, string>;
}
