// The LLM gateway: the only path to a model (design §7, §9 item 8; PC §4.6; INV-05, INV-31). Per call:
//
//   redact + schema-check the input → requestKey → in-memory cache hit? → (per attempt, at most two)
//   input-size bound → concurrency slot → reserveSpend at worst case (refused: zero provider calls)
//   → dispatch → validate → settleSpend → valid: cache and return; invalid: retry once with the
//   errors appended to the system prompt, under a separate reservation; invalid twice: failed.
//
// An attempt that reached the provider but never got an answer (timeout, crash, an unknown error) is
// not settled: its reservation keeps counting against its own day at the reserved cost (V-23).
// Only validated outputs are cached, so a failure is never reused (OV5-13). Logs and ledger rows carry
// IDs, counts and codes only, never prompt or output content (design §11).
import { Buffer } from 'node:buffer';
import { canonicalJson } from '#shared/canonical.ts';
import { createLimiter } from '#shared/concurrency.ts';
import type { LimitsConfig, RulesConfig } from '#shared/config.ts';
import type { LlmTask } from '#shared/enums.ts';
import { LLM_TASK_SCHEMAS, strictJsonSchema, type LlmInput, type LlmOutput } from '#shared/llm/schemas.ts';
import type { SpendCommands } from '../commands/spend-api.ts';
import type { BuiltInput } from './inputs/types.ts';
import { createPrompts, retrySystemPrompt, type PromptSet } from './prompts/index.ts';
import { LlmProviderError, type LlmErrorKind, type LlmProvider, type LlmResponse } from './providers/provider.ts';
import { redactStrings } from './redact.ts';
import { requestKey } from './requestKey.ts';
import { validateOutput, type ValidationCode, type ValidationIssue } from './validators/index.ts';

export interface PreparedRequest<T extends LlmTask> {
  readonly task: T;
  readonly promptVersion: string;
  readonly model: string;
  readonly system: string;
  /** Redacted and schema-checked: exactly what is keyed and sent. */
  readonly input: LlmInput<T>;
  readonly requestKey: string;
}

/** A provider error kind, or a refusal before dispatch. */
export type LlmFailureReason = LlmErrorKind | 'input_too_large' | 'aborted' | 'spend_error';

export type LlmCallResult<T extends LlmTask> =
  | {
      readonly status: 'ok';
      readonly output: LlmOutput<T>;
      /** Deterministic corrections the validator made (e.g. the likely_agreed downgrade). */
      readonly notes: readonly ValidationIssue[];
      readonly requestKey: string;
      readonly promptVersion: string;
      readonly model: string;
      readonly cached: boolean;
      /** Provider calls made by this call (0 on a cache hit). */
      readonly attempts: number;
    }
  | {
      /** Shown as the uncertainty labels (PC §4.11): "Impact uncertain", "Relevance uncertain". */
      readonly status: 'failed';
      readonly reason: LlmFailureReason;
      readonly errorCodes: readonly ValidationCode[];
      readonly requestKey: string;
      readonly attempts: number;
    }
  /** The daily cap refused a reservation: "AI analysis is paused for today" (R2-12). */
  | { readonly status: 'budget_paused'; readonly requestKey: string; readonly attempts: number };

export type LlmAttemptOutcome = 'ok' | 'invalid' | 'error' | 'budget_refused' | 'input_too_large' | 'aborted' | 'spend_error';

/** Log events carry IDs, counts and codes only, never prompt or output content (design §11). */
export type LlmLogEvent =
  | { readonly event: 'llm.cache_hit'; readonly task: LlmTask; readonly requestKey: string; readonly runId: string | null }
  | {
      readonly event: 'llm.attempt';
      readonly task: LlmTask;
      readonly requestKey: string;
      readonly runId: string | null;
      readonly attempt: number;
      readonly outcome: LlmAttemptOutcome;
      readonly ledgerId: number | null;
      readonly inputTokens: number;
      readonly outputTokens: number;
      readonly latencyMs: number;
      readonly codes: readonly string[];
    };

export interface GatewayConfig {
  readonly provider: LlmProvider;
  /** reserveSpend and settleSpend only (design §3: llm → commands/spend-api.ts). */
  readonly spend: SpendCommands;
  /** The model for the current mode (limits.llm.model.fixture in Increment 1). */
  readonly model: string;
  readonly limits: LimitsConfig;
  readonly rules: RulesConfig;
  readonly prompts?: PromptSet;
  readonly log?: (event: LlmLogEvent) => void;
  /** Validated outputs kept in memory, by requestKey (default 500; the oldest is dropped first). */
  readonly cacheEntries?: number;
}

export interface CallOptions {
  readonly runId: string | null;
  /** Aborts a queued or in-flight call (a superseded run, a reset). */
  readonly signal?: AbortSignal;
}

export interface LlmGateway {
  readonly model: string;
  readonly prompts: PromptSet;
  /** What a call would key and send; also used to compute fixture names (plan §13.1 "report keys"). */
  prepare<T extends LlmTask>(built: BuiltInput<T>): PreparedRequest<T>;
  call<T extends LlmTask>(built: BuiltInput<T>, options: CallOptions): Promise<LlmCallResult<T>>;
  /** Called on reset (and on any variant change, which only a reset makes): drops every cached output. */
  clearCache(): void;
}

/** Redact, check against the task's strict input schema, and key (C11: one key for cache, fixtures, variants). */
export function prepareRequest<T extends LlmTask>(built: BuiltInput<T>, setup: { readonly model: string; readonly prompts: PromptSet }): PreparedRequest<T> {
  const prompt = setup.prompts[built.task];
  const parsed = LLM_TASK_SCHEMAS[built.task].input.safeParse(redactStrings(built.input));
  if (!parsed.success) {
    const where = parsed.error.issues.map((i) => `${i.path.join('.') || 'input'} (${i.code})`).join(', ');
    throw new Error(`LLM input for ${built.task} does not match its schema: ${where}`);
  }
  const input = parsed.data as LlmInput<T>;
  return {
    task: built.task,
    promptVersion: prompt.version,
    model: setup.model,
    system: prompt.system,
    input,
    requestKey: requestKey({ task: built.task, promptVersion: prompt.version, model: setup.model, input }),
  };
}

/** Message framing allowance on top of the byte counts. */
const FRAMING_TOKENS = 64;
/** Typical bytes per token for English and code; sets the byte budget an input may use (review #1). */
const BYTES_PER_TOKEN = 4;

/**
 * A guaranteed upper bound on input tokens: a byte-level BPE token covers at least one byte, so
 * tokens ≤ bytes. The response schema is counted twice because providers render it in their own form.
 * It sizes the worst-case reservation (so settlement never exceeds it); the size limit itself is a
 * byte budget of maxInputTokens × BYTES_PER_TOKEN.
 */
function inputTokenBound(system: string, input: unknown, schema: unknown): number {
  const bytes = (s: string) => Buffer.byteLength(s, 'utf8');
  return bytes(system) + bytes(canonicalJson(input)) + 2 * bytes(JSON.stringify(schema)) + FRAMING_TOKENS;
}

/** Rejects as soon as `signal` aborts, so a stalled provider can't hold a concurrency slot (review #3). */
function raceAbort<T>(promise: Promise<T>, signal: AbortSignal | undefined): Promise<T> {
  if (!signal) return promise;
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(new Error('aborted by the caller'));
    if (signal.aborted) return onAbort();
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener('abort', onAbort);
        reject(error);
      },
    );
  });
}

type Attempt =
  | { readonly kind: 'valid'; readonly output: unknown; readonly notes: readonly ValidationIssue[] }
  | { readonly kind: 'invalid'; readonly errors: readonly ValidationIssue[] }
  | { readonly kind: 'budget' }
  | { readonly kind: 'failed'; readonly reason: LlmFailureReason; readonly called: boolean };

export function createLlmGateway(config: GatewayConfig): LlmGateway {
  const prompts = config.prompts ?? createPrompts(config.rules.llmOutput);
  const limiter = createLimiter(config.limits.concurrency.llm);
  const cache = new Map<string, { readonly output: unknown; readonly notes: readonly ValidationIssue[] }>();
  /** ≤ 0 disables the cache (review #9). */
  const cacheEntries = config.cacheEntries ?? 500;
  /** Bumped by clearCache(): a call that started before it never writes into the cache (review #4). */
  let cacheEpoch = 0;
  const inFlight = new Map<string, Promise<LlmCallResult<LlmTask>>>();
  const log = config.log ?? (() => {});
  const { maxInputTokens, maxOutputTokens: maxOutputByTask, pricePerMillionTokens: price } = config.limits.llm;
  const cost = (inputTokens: number, outputTokens: number) => (inputTokens * price.input + outputTokens * price.output) / 1_000_000;

  const prepare = <T extends LlmTask>(built: BuiltInput<T>) => prepareRequest(built, { model: config.model, prompts });

  async function attemptOnce<T extends LlmTask>(prepared: PreparedRequest<T>, system: string, attempt: number, options: CallOptions): Promise<Attempt> {
    const { task, requestKey: key } = prepared;
    const schema = strictJsonSchema(task);
    const maxOutputTokens = maxOutputByTask[task];
    const record = (outcome: LlmAttemptOutcome, extra: Partial<Extract<LlmLogEvent, { event: 'llm.attempt' }>> = {}) =>
      log({ event: 'llm.attempt', task, requestKey: key, runId: options.runId, attempt, outcome, ledgerId: null, inputTokens: 0, outputTokens: 0, latencyMs: 0, codes: [], ...extra });

    if (options.signal?.aborted) {
      record('aborted');
      return { kind: 'failed', reason: 'aborted', called: false };
    }
    const inputBound = inputTokenBound(system, prepared.input, schema);
    if (inputBound > maxInputTokens * BYTES_PER_TOKEN) {
      record('input_too_large');
      return { kind: 'failed', reason: 'input_too_large', called: false };
    }

    let release: () => void;
    try {
      release = await limiter.acquire(options.signal);
    } catch {
      record('aborted');
      return { kind: 'failed', reason: 'aborted', called: false };
    }
    try {
      // Worst case: the configured maximum, or this attempt's guaranteed bound if that is larger.
      const reservedInputTokens = Math.max(maxInputTokens, inputBound);
      const reservation = config.spend.reserveSpend({
        runId: options.runId,
        purpose: task,
        model: prepared.model,
        maxInputTokens: reservedInputTokens,
        maxOutputTokens,
        reservedMaxCost: cost(reservedInputTokens, maxOutputTokens),
      });
      if (!reservation.ok) {
        record('spend_error', { codes: [reservation.code] });
        return { kind: 'failed', reason: 'spend_error', called: false };
      }
      if (!reservation.value.reserved) {
        record('budget_refused', { codes: [reservation.value.reason] });
        return { kind: 'budget' };
      }
      const ledgerId = reservation.value.ledgerId;
      const settle = (usage: LlmResponse['usage'], latencyMs: number, outcome: 'ok' | 'invalid' | 'error'): string[] => {
        try {
          const settled = config.spend.settleSpend({ ledgerId, ...usage, actualCost: cost(usage.inputTokens, usage.outputTokens), latencyMs, outcome });
          return settled.ok ? [] : ['settle_failed'];
        } catch {
          return ['settle_failed']; // the row stays reserved: counted at its worst case, never under
        }
      };

      const started = performance.now();
      let response: LlmResponse;
      try {
        const dispatched = config.provider.complete({
          task,
          requestKey: key,
          promptVersion: prepared.promptVersion,
          model: prepared.model,
          system,
          input: prepared.input,
          schema,
          maxOutputTokens,
          signal: options.signal ?? new AbortController().signal,
        });
        response = await raceAbort(dispatched, options.signal);
      } catch (error) {
        const latencyMs = Math.round(performance.now() - started);
        const providerError = error instanceof LlmProviderError ? error : null;
        // Unknown errors, and an abort while waiting, are treated as dispatched: the reservation stays
        // counted (V-23), and a late answer is ignored.
        const usage = providerError?.usage ?? (providerError && !providerError.dispatched ? { inputTokens: 0, outputTokens: 0 } : undefined);
        const codes = usage ? settle(usage, latencyMs, 'error') : [];
        if (options.signal?.aborted) {
          record('aborted', { ledgerId, latencyMs, ...usage, codes });
          return { kind: 'failed', reason: 'aborted', called: true };
        }
        const kind = providerError?.kind ?? 'transient';
        record(kind === 'invalid_output' ? 'invalid' : 'error', { ledgerId, latencyMs, ...usage, codes: [kind, ...codes] });
        if (kind === 'invalid_output') return { kind: 'invalid', errors: [{ code: 'schema', detail: 'the answer was not JSON that matches the response schema' }] };
        return { kind: 'failed', reason: kind, called: true };
      }

      const validation = validateOutput(task, prepared.input, response.output, config.rules.llmOutput, config.provider.name === 'live');
      const outcome = validation.ok ? 'ok' : 'invalid';
      const settleCodes = settle(response.usage, response.latencyMs, outcome);
      record(outcome, {
        ledgerId,
        inputTokens: response.usage.inputTokens,
        outputTokens: response.usage.outputTokens,
        latencyMs: response.latencyMs,
        codes: [...(validation.ok ? validation.notes : validation.errors).map((e) => e.code), ...settleCodes],
      });
      return validation.ok ? { kind: 'valid', output: validation.output, notes: validation.notes } : { kind: 'invalid', errors: validation.errors };
    } finally {
      release();
    }
  }

  async function call<T extends LlmTask>(built: BuiltInput<T>, options: CallOptions): Promise<LlmCallResult<T>> {
    const prepared = prepare(built);
    const key = prepared.requestKey;
    const ok = (output: unknown, notes: readonly ValidationIssue[], cached: boolean, attempts: number): LlmCallResult<T> => ({
      status: 'ok',
      output: structuredClone(output) as LlmOutput<T>,
      notes,
      requestKey: key,
      promptVersion: prepared.promptVersion,
      model: prepared.model,
      cached,
      attempts,
    });

    const hit = cache.get(key);
    if (hit) {
      log({ event: 'llm.cache_hit', task: prepared.task, requestKey: key, runId: options.runId });
      return ok(hit.output, hit.notes, true, 0);
    }

    // Review #5: a concurrent call with the same key shares the one in flight (one reservation, one
    // dispatch). If that one was aborted by its own caller, this caller runs its own.
    const shared = inFlight.get(key) as Promise<LlmCallResult<T>> | undefined;
    if (shared) {
      const result = await shared;
      if (result.status === 'failed' && result.reason === 'aborted' && !options.signal?.aborted) return call(built, options);
      return result.status === 'ok' ? { ...result, output: structuredClone(result.output) } : result;
    }
    const running = run(prepared, options, ok);
    inFlight.set(key, running);
    try {
      return await running;
    } finally {
      if (inFlight.get(key) === running) inFlight.delete(key);
    }
  }

  async function run<T extends LlmTask>(
    prepared: PreparedRequest<T>,
    options: CallOptions,
    ok: (output: unknown, notes: readonly ValidationIssue[], cached: boolean, attempts: number) => LlmCallResult<T>,
  ): Promise<LlmCallResult<T>> {
    const key = prepared.requestKey;
    const epoch = cacheEpoch;
    let system = prepared.system;
    let errors: readonly ValidationIssue[] = [];
    let calls = 0;
    const codes = () => [...new Set(errors.map((e) => e.code))];
    for (let attempt = 1; attempt <= 2; attempt++) {
      const result = await attemptOnce(prepared, system, attempt, options);
      if (result.kind === 'budget') return { status: 'budget_paused', requestKey: key, attempts: calls };
      if (result.kind === 'failed') {
        // Review #7: keep the first attempt's validation codes when the retry fails another way.
        return { status: 'failed', reason: result.reason, errorCodes: codes(), requestKey: key, attempts: calls + (result.called ? 1 : 0) };
      }
      calls++;
      if (result.kind === 'valid') {
        // Review #4: a reset (clearCache) or an abort during the call makes its output stale.
        if (epoch !== cacheEpoch || options.signal?.aborted) return { status: 'failed', reason: 'aborted', errorCodes: [], requestKey: key, attempts: calls };
        if (cacheEntries > 0) {
          if (cache.size >= cacheEntries) cache.delete(cache.keys().next().value as string);
          cache.set(key, { output: structuredClone(result.output), notes: result.notes });
        }
        return ok(result.output, result.notes, false, calls);
      }
      errors = result.errors;
      system = retrySystemPrompt(prepared.system, errors);
    }
    return { status: 'failed', reason: 'invalid_output', errorCodes: codes(), requestKey: key, attempts: calls };
  }

  const clearCache = () => {
    cacheEpoch++;
    cache.clear();
    inFlight.clear();
  };

  return { model: config.model, prompts, prepare, call, clearCache };
}
