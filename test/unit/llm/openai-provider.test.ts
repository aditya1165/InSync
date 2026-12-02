import { describe, expect, it, vi } from 'vitest';
import { createLlmGateway } from '../../../server/llm/gateway.ts';
import { buildExtractDecisionsInput } from '../../../server/llm/inputs/extractDecisions.ts';
import { createOpenAiProvider } from '../../../server/llm/providers/openai.ts';
import { createFakeLedger, hesitantThread, loadLimits, loadRules } from './helpers.ts';

const content = (text: string) => ({ type: 'output_text', text });
const response = (part: object, status = 'completed') => Response.json({
  status, usage: { input_tokens: 19, output_tokens: 8 },
  output: [{ type: 'reasoning' }, { type: 'message', role: 'assistant', content: [part] }],
});
const request = buildExtractDecisionsInput(hesitantThread());
const run = { runId: null };
const limits = loadLimits();

function setup() {
  const fetch = vi.fn<typeof globalThis.fetch>();
  const spend = createFakeLedger({ capUsd: limits.spend.dailyCapUsd });
  const provider = createOpenAiProvider({ apiKey: 'test-key', reasoningEffort: 'minimal', fetch });
  const gateway = createLlmGateway({ provider, spend, model: 'test-model', limits, rules: loadRules() });
  return { fetch, spend, gateway };
}

describe('OpenAI Responses provider through the LLM gateway', () => {
  it('uses strict stateless output and bills the reported usage once', async () => {
    const { fetch, spend, gateway } = setup();
    fetch.mockResolvedValueOnce(response(content('{"candidates":[]}')));
    await expect(gateway.call(request, run)).resolves.toMatchObject({ status: 'ok', output: { candidates: [] } });
    await expect(gateway.call(request, run)).resolves.toMatchObject({ status: 'ok', cached: true });
    expect(fetch).toHaveBeenCalledTimes(1);
    const [endpoint, options] = fetch.mock.calls[0]!;
    expect(endpoint).toBe('https://api.openai.com/v1/responses');
    expect(options).toMatchObject({ method: 'POST', redirect: 'error', headers: { authorization: 'Bearer test-key' } });
    const payload = JSON.parse(options?.body as string);
    expect(payload).toMatchObject({
      model: 'test-model', store: false, tools: [], max_output_tokens: limits.llm.maxOutputTokens.extract_decisions,
      reasoning: { effort: 'minimal' },
      text: { format: { type: 'json_schema', strict: true, name: 'extract_decisions' } },
    });
    expect(payload.input.map(({ role }: { role: string }) => role)).toEqual(['system', 'user']);
    expect(JSON.parse(payload.input[1].content)).toEqual(gateway.prepare(request).input);
    expect(spend.rows[0]?.settle).toMatchObject({ inputTokens: 19, outputTokens: 8, outcome: 'ok' });
  });

  it('settles a refusal using reported usage without quoting it or retrying', async () => {
    const { fetch, spend, gateway } = setup();
    fetch.mockResolvedValueOnce(response({ type: 'refusal', refusal: 'Refusal details' }));
    await expect(gateway.call(request, run)).resolves.toMatchObject({ status: 'failed', reason: 'refused', attempts: 1 });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(spend.rows[0]?.settle).toMatchObject({ inputTokens: 19, outputTokens: 8, outcome: 'error' });
  });

  it('settles an incomplete response before the gateway reserves and retries', async () => {
    const { fetch, spend, gateway } = setup();
    fetch.mockResolvedValueOnce(response(content('{"candidates":['), 'incomplete'))
      .mockResolvedValueOnce(response(content('{"candidates":[]}')));
    await expect(gateway.call(request, run)).resolves.toMatchObject({ status: 'ok', attempts: 2 });
    expect(spend.rows.map(({ settle }) => settle?.outcome)).toEqual(['invalid', 'ok']);
  });

  it('leaves an unmeasured dispatched request reserved and makes no automatic retry on a 429', async () => {
    const { fetch, spend, gateway } = setup();
    fetch.mockResolvedValueOnce(new Response(null, { status: 429 }));
    await expect(gateway.call(request, run)).resolves.toMatchObject({ status: 'failed', reason: 'rate_limited', attempts: 1 });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(spend.rows[0]?.state).toBe('reserved');
  });
});
