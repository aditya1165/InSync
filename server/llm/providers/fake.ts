// The fake provider for tests (plan §10 step 7): scripted outputs, usage, delays and errors, and a
// crash after dispatch (the request is sent, then nothing ever answers, as when the process dies).
// It records every request and the peak number in flight, for the concurrency-limit test.
import { delay } from '../delay.ts';
import { LlmProviderError, type LlmProvider, type LlmRequest } from './provider.ts';

export type FakeStep =
  | { readonly output: unknown; readonly usage?: { readonly inputTokens: number; readonly outputTokens: number }; readonly delayMs?: number }
  /** Thrown as is; a non-LlmProviderError stands for an unknown failure. */
  | { readonly error: Error; readonly delayMs?: number }
  | { readonly crash: true };

export interface FakeProvider extends LlmProvider {
  readonly requests: readonly LlmRequest[];
  readonly inFlight: number;
  readonly maxInFlight: number;
}

export function createFakeProvider(script: readonly FakeStep[] | ((request: LlmRequest, index: number) => FakeStep)): FakeProvider {
  const requests: LlmRequest[] = [];
  let inFlight = 0;
  let maxInFlight = 0;

  const stepFor = (request: LlmRequest, index: number): FakeStep => {
    if (typeof script === 'function') return script(request, index);
    const step = script[index];
    if (step === undefined) throw new Error(`fake provider: no scripted step for call ${index + 1}`);
    return step;
  };

  return {
    name: 'fake',
    get requests() {
      return requests;
    },
    get inFlight() {
      return inFlight;
    },
    get maxInFlight() {
      return maxInFlight;
    },
    async complete(request) {
      const index = requests.length;
      requests.push(request);
      const step = stepFor(request, index);
      if ('crash' in step) return new Promise<never>(() => {});
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      const started = performance.now();
      try {
        try {
          await delay(step.delayMs ?? 0, request.signal);
        } catch {
          throw new LlmProviderError('transient', true, 'aborted in flight');
        }
        if ('error' in step) throw step.error;
        return {
          output: structuredClone(step.output),
          usage: step.usage ?? { inputTokens: 0, outputTokens: 0 },
          latencyMs: Math.round(performance.now() - started),
        };
      } finally {
        inFlight--;
      }
    },
  };
}
