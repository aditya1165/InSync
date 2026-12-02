// The LLM provider interface (design §7; PC §4.6). Only the gateway calls a provider, after redaction,
// pseudonymization and a worst-case spend reservation (INV-05, INV-31). Providers: `fixture` (replays
// hand-written outputs by requestKey, with variants 5a/5b, INV-11) and `fake` (tests) in Increment 1;
// `live` (OpenAI Structured Outputs, no tools) in Increment 2.
import type { LlmTask } from '#shared/enums.ts';

export interface LlmRequest {
  readonly task: LlmTask;
  readonly requestKey: string;
  readonly promptVersion: string;
  readonly model: string;
  readonly system: string;
  /** The redacted, pseudonymized JSON data block. */
  readonly input: unknown;
  /** strictJsonSchema(task) */
  readonly schema: Record<string, unknown>;
  readonly maxOutputTokens: number;
  readonly signal: AbortSignal;
}

export interface LlmResponse {
  /** Parsed JSON, not yet validated: the gateway validates it (one retry, then uncertainty labels). */
  readonly output: unknown;
  readonly usage: { readonly inputTokens: number; readonly outputTokens: number };
  readonly latencyMs: number;
}

export type LlmErrorKind = 'timeout' | 'rate_limited' | 'transient' | 'invalid_output' | 'missing_fixture' | 'refused';

export class LlmProviderError extends Error {
  readonly kind: LlmErrorKind;
  /** Whether the request reached the provider (it then stays charged at its reservation, V-23). */
  readonly dispatched: boolean;
  readonly usage: LlmResponse['usage'] | undefined;
  constructor(kind: LlmErrorKind, dispatched: boolean, message?: string, usage?: LlmResponse['usage']) {
    super(message ?? `LLM ${kind}`);
    this.name = 'LlmProviderError';
    this.kind = kind;
    this.dispatched = dispatched;
    this.usage = usage;
  }
}

export interface LlmProvider {
  readonly name: 'fixture' | 'fake' | 'live';
  complete(request: LlmRequest): Promise<LlmResponse>;
}
