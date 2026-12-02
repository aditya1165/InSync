import { z } from 'zod';
import { canonicalJson } from '#shared/canonical.ts';
import type { LimitsConfig } from '#shared/config.ts';
import { LlmProviderError, type LlmProvider, type LlmRequest, type LlmResponse } from './provider.ts';

const responseEnvelope = z.object({
  status: z.enum(['completed', 'incomplete', 'failed', 'cancelled', 'queued', 'in_progress']),
  usage: z.object({ input_tokens: z.int().nonnegative(), output_tokens: z.int().nonnegative() }).nullish(),
  output: z.array(z.object({ type: z.string(), role: z.string().optional(), content: z.unknown().optional() })),
});
const messageContent = z.array(z.object({ type: z.string(), text: z.string().optional() }));

interface OpenAiOptions {
  apiKey: string;
  reasoningEffort?: NonNullable<LimitsConfig['llm']['liveReasoningEffort']>;
  timeoutMs?: number;
  fetch?: typeof globalThis.fetch;
}

function parseOutput(response: z.infer<typeof responseEnvelope>, usage: LlmResponse['usage']): unknown {
  const text: string[] = [];
  for (const item of response.output) {
    if (item.type !== 'message' || item.role !== 'assistant') continue;
    const parsed = messageContent.safeParse(item.content);
    if (!parsed.success) return null; // the gateway settles usage and retries invalid output once
    for (const part of parsed.data) {
      if (part.type === 'refusal') throw new LlmProviderError('refused', true, undefined, usage);
      if (part.type === 'output_text' && part.text !== undefined) text.push(part.text);
    }
  }
  if (response.status === 'incomplete') return null;
  if (response.status !== 'completed') throw new LlmProviderError('transient', true, undefined, usage);
  try {
    return JSON.parse(text.join('')) as unknown;
  } catch {
    return null;
  }
}

/** Stateless Responses API transport. The gateway owns validation, billing reservations and retries. */
export function createOpenAiProvider(options: OpenAiOptions): LlmProvider {
  const fetch = options.fetch ?? globalThis.fetch;
  const timeoutMs = options.timeoutMs ?? 15_000;

  return {
    name: 'live',
    async complete(request: LlmRequest): Promise<LlmResponse> {
      if (request.signal.aborted) throw new LlmProviderError('transient', false);
      const started = performance.now();
      const timeout = AbortSignal.timeout(timeoutMs);
      const signal = AbortSignal.any([request.signal, timeout]);
      let response: Response;
      try {
        response = await fetch('https://api.openai.com/v1/responses', {
          method: 'POST', redirect: 'error', signal,
          headers: { authorization: `Bearer ${options.apiKey}`, 'content-type': 'application/json' },
          body: JSON.stringify({
            model: request.model,
            store: false,
            tools: [],
            input: [
              { role: 'system', content: request.system },
              { role: 'user', content: canonicalJson(request.input) },
            ],
            max_output_tokens: request.maxOutputTokens,
            ...(options.reasoningEffort ? { reasoning: { effort: options.reasoningEffort } } : {}),
            text: { format: { type: 'json_schema', strict: true, name: request.task, schema: request.schema } },
          }),
        });
      } catch {
        throw new LlmProviderError(timeout.aborted ? 'timeout' : 'transient', true);
      }
      if (!response.ok) {
        await response.body?.cancel();
        throw new LlmProviderError(response.status === 429 ? 'rate_limited' : 'transient', true);
      }
      const raw = await response.json().catch(() => {
        throw new LlmProviderError(timeout.aborted ? 'timeout' : 'invalid_output', true);
      });
      const parsed = responseEnvelope.safeParse(raw);
      if (!parsed.success || !parsed.data.usage) throw new LlmProviderError('invalid_output', true);
      const usage = { inputTokens: parsed.data.usage.input_tokens, outputTokens: parsed.data.usage.output_tokens };
      const output = parseOutput(parsed.data, usage);
      return { output, usage, latencyMs: Math.round(performance.now() - started) };
    },
  };
}
