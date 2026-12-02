// The gateway flow (plan §10 step 5): requestKey → cache → worst-case reserveSpend → dispatch →
// validate → one retry with the errors appended (a separate reservation) → settleSpend → a result or
// failed. Plus redaction and pseudonyms on what is sent, the concurrency limit, and logs without
// prompt content.
import { Buffer } from 'node:buffer';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { strictJsonSchema, type LlmOutput } from '#shared/llm/schemas.ts';
import { createLlmGateway, type GatewayConfig, type LlmLogEvent } from '../../../server/llm/gateway.ts';
import { buildExplainImpactInput } from '../../../server/llm/inputs/explainImpact.ts';
import { buildExtractDecisionsInput } from '../../../server/llm/inputs/extractDecisions.ts';
import { createFakeProvider, type FakeStep } from '../../../server/llm/providers/fake.ts';
import { LlmProviderError } from '../../../server/llm/providers/provider.ts';
import { requestKey } from '../../../server/llm/requestKey.ts';
import { agreedThread, createFakeLedger, hesitantThread, loadLimits, loadRules, USER_IDS, worstCase } from './helpers.ts';

const rules = loadRules();
const limits = loadLimits();
const MODEL = limits.llm.model.fixture;

const VALID: LlmOutput<'extract_decisions'> = {
  candidates: [{ proposal_msg_id: 'm1', summary: 'Add isVerified to the account response.', status: 'unresolved', agreement_msg_ids: [], change_msg_ids: [], mentioned_identifiers: ['isVerified'] }],
};
const FORGED: LlmOutput<'extract_decisions'> = { candidates: [{ ...VALID.candidates[0]!, proposal_msg_id: 'm99' }] };

function setup(script: readonly FakeStep[] | ((request: never, index: number) => FakeStep), over: Partial<GatewayConfig> = {}) {
  const provider = createFakeProvider(script as never);
  const ledger = createFakeLedger({ capUsd: limits.spend.dailyCapUsd });
  const events: LlmLogEvent[] = [];
  const gateway = createLlmGateway({ provider, spend: ledger, model: MODEL, limits, rules, log: (e) => events.push(e), ...over });
  return { provider, ledger, events, gateway };
}

const run = { runId: '00000000-0000-4000-8000-000000000001' };
const ok = (output: unknown, usage = { inputTokens: 120, outputTokens: 40 }): FakeStep => ({ output, usage });

afterEach(() => vi.restoreAllMocks());

describe('the happy path', () => {
  it('reserves the worst case, dispatches once, validates and settles the actual usage', async () => {
    const { gateway, provider, ledger } = setup([ok(VALID)]);
    const result = await gateway.call(buildExtractDecisionsInput(hesitantThread()), run);
    expect(result.status).toBe('ok');
    if (result.status === 'ok') {
      expect(result.output).toEqual(VALID);
      expect(result.cached).toBe(false);
      expect(result.attempts).toBe(1);
    }
    expect(provider.requests).toHaveLength(1);
    expect(ledger.rows).toHaveLength(1);
    const row = ledger.rows[0]!;
    expect(row.input).toEqual({
      runId: run.runId,
      purpose: 'extract_decisions',
      model: MODEL,
      maxInputTokens: limits.llm.maxInputTokens,
      maxOutputTokens: limits.llm.maxOutputTokens.extract_decisions,
      reservedMaxCost: worstCase(limits, 'extract_decisions'),
    });
    expect(row.state).toBe('settled');
    const price = limits.llm.pricePerMillionTokens;
    expect(row.settle).toMatchObject({ inputTokens: 120, outputTokens: 40, outcome: 'ok' });
    expect(row.settle?.actualCost).toBeCloseTo((120 * price.input + 40 * price.output) / 1_000_000, 12);
  });

  it('sends the prompt, the strict schema, the task’s max output tokens and the request key', async () => {
    const { gateway, provider } = setup([ok(VALID)]);
    const built = buildExtractDecisionsInput(hesitantThread());
    await gateway.call(built, run);
    const prepared = gateway.prepare(built);
    const request = provider.requests[0]!;
    expect(request.task).toBe('extract_decisions');
    expect(request.system).toBe(gateway.prompts.extract_decisions.system);
    expect(request.promptVersion).toBe(gateway.prompts.extract_decisions.version);
    expect(request.model).toBe(MODEL);
    expect(request.schema).toEqual(strictJsonSchema('extract_decisions'));
    expect(request.maxOutputTokens).toBe(limits.llm.maxOutputTokens.extract_decisions);
    expect(request.requestKey).toBe(prepared.requestKey);
    expect(request.requestKey).toBe(requestKey({ task: 'extract_decisions', promptVersion: prepared.promptVersion, model: MODEL, input: prepared.input }));
  });

  it('sends the data block as JSON whose items carry IDs (PC §4.6)', async () => {
    const { gateway, provider } = setup([ok(VALID)]);
    await gateway.call(buildExtractDecisionsInput(hesitantThread()), run);
    const input = provider.requests[0]!.input as { thread: { thread_id: string; messages: Array<{ id: string }> } };
    expect(JSON.parse(JSON.stringify(input))).toEqual(input);
    expect(input.thread.thread_id).toBeTruthy();
    for (const m of input.thread.messages) expect(m.id).toMatch(/\S/);
  });
});

describe('what is sent is redacted and pseudonymized', () => {
  const secret = ['gh', 'p_abcdefghijklmnopqrstuvwxyz0123'].join('');

  it('masks a planted secret before keying and sending (NFR-PR-02)', async () => {
    const { gateway, provider } = setup([ok(VALID)]);
    const thread = hesitantThread();
    const tainted = { messages: [{ ...thread.messages[0]!, text: `${thread.messages[0]!.text} token ${secret}` }, thread.messages[1]!] };
    const built = buildExtractDecisionsInput(tainted);
    await gateway.call(built, run);
    expect(JSON.stringify(provider.requests[0])).not.toContain(secret);
    expect(JSON.stringify(gateway.prepare(built).input)).not.toContain(secret);
  });

  it('never sends a real user ID, even one only mentioned in text or present on a reaction', async () => {
    const { gateway, provider } = setup([ok(VALID)]);
    await gateway.call(buildExtractDecisionsInput(hesitantThread()), run);
    const sent = JSON.stringify(provider.requests[0]);
    for (const id of USER_IDS) expect(sent).not.toContain(id);
  });

  it('refuses an input that does not match the task’s strict input schema, before any spend', async () => {
    const { gateway, provider, ledger } = setup([ok(VALID)]);
    const built = buildExtractDecisionsInput(hesitantThread());
    const bad = { ...built, input: { ...built.input, prState: 'merged' } as never };
    await expect(gateway.call(bad, run)).rejects.toThrow();
    expect(provider.requests).toHaveLength(0);
    expect(ledger.rows).toHaveLength(0);
  });
});

describe('the cache (C11, INV-07)', () => {
  it('a second identical call is served from the cache: no provider call, no reservation', async () => {
    const { gateway, provider, ledger, events } = setup([ok(VALID)]);
    const built = buildExtractDecisionsInput(hesitantThread());
    await gateway.call(built, run);
    const second = await gateway.call(buildExtractDecisionsInput(hesitantThread()), run);
    expect(second.status).toBe('ok');
    if (second.status === 'ok') {
      expect(second.cached).toBe(true);
      expect(second.output).toEqual(VALID);
      expect(second.requestKey).toBe(gateway.prepare(built).requestKey);
    }
    expect(provider.requests).toHaveLength(1);
    expect(ledger.rows).toHaveLength(1);
    expect(events.some((e) => e.event === 'llm.cache_hit')).toBe(true);
  });

  it('never caches a failure: a later call reaches the provider again (OV5-13)', async () => {
    const { gateway, provider } = setup([ok(FORGED), ok(FORGED), ok(VALID)]);
    const built = buildExtractDecisionsInput(hesitantThread());
    expect((await gateway.call(built, run)).status).toBe('failed');
    const again = await gateway.call(built, run);
    expect(again.status).toBe('ok');
    expect(provider.requests).toHaveLength(3);
  });

  it('clearCache() makes the next call reach the provider (reset hook)', async () => {
    const { gateway, provider } = setup([ok(VALID), ok(VALID)]);
    const built = buildExtractDecisionsInput(hesitantThread());
    await gateway.call(built, run);
    gateway.clearCache();
    const again = await gateway.call(built, run);
    expect(again.status === 'ok' && again.cached).toBe(false);
    expect(provider.requests).toHaveLength(2);
  });

  it('a different model or prompt version is a different request (OV-10)', () => {
    const built = buildExtractDecisionsInput(hesitantThread());
    const a = setup([]).gateway.prepare(built);
    const b = setup([], { model: 'other-model' }).gateway.prepare(built);
    expect(b.requestKey).not.toBe(a.requestKey);
  });

  it('returns a copy: mutating a result never changes the cached output', async () => {
    const { gateway } = setup([ok(VALID)]);
    const built = buildExtractDecisionsInput(hesitantThread());
    const first = await gateway.call(built, run);
    if (first.status === 'ok') (first.output.candidates[0] as { summary: string }).summary = 'changed';
    const second = await gateway.call(built, run);
    expect(second.status === 'ok' && second.output).toEqual(VALID);
  });
});

describe('one retry (NFR-RL-03, §14.73 unit half)', () => {
  it('invalid then valid succeeds, with the errors appended to the second request', async () => {
    const { gateway, provider, ledger } = setup([ok(FORGED), ok(VALID)]);
    const result = await gateway.call(buildExtractDecisionsInput(hesitantThread()), run);
    expect(result.status).toBe('ok');
    if (result.status === 'ok') expect(result.attempts).toBe(2);
    expect(provider.requests).toHaveLength(2);
    const [first, second] = provider.requests;
    expect(second!.system.startsWith(first!.system)).toBe(true);
    expect(second!.system).toContain('m99');
    expect(second!.requestKey).toBe(first!.requestKey);
    expect(second!.input).toEqual(first!.input);
    expect(ledger.rows.map((r) => [r.state, r.settle?.outcome])).toEqual([
      ['settled', 'invalid'],
      ['settled', 'ok'],
    ]);
  });

  it('invalid twice → failed, with no third call', async () => {
    const { gateway, provider } = setup([ok(FORGED), ok(FORGED), ok(VALID)]);
    const result = await gateway.call(buildExtractDecisionsInput(hesitantThread()), run);
    expect(result.status).toBe('failed');
    if (result.status === 'failed') {
      expect(result.reason).toBe('invalid_output');
      expect(result.errorCodes).toContain('unknown_id');
      expect(result.attempts).toBe(2);
    }
    expect(provider.requests).toHaveLength(2);
  });

  it('an unparseable provider output counts as invalid and is retried once', async () => {
    const { gateway, provider } = setup([{ error: new LlmProviderError('invalid_output', true) }, ok(VALID)]);
    const result = await gateway.call(buildExtractDecisionsInput(hesitantThread()), run);
    expect(result.status).toBe('ok');
    expect(provider.requests).toHaveLength(2);
  });
});

describe('provider failures', () => {
  it('a missing fixture fails at once, makes no retry, and settles the undispatched attempt at zero', async () => {
    const { gateway, provider, ledger } = setup([{ error: new LlmProviderError('missing_fixture', false) }, ok(VALID)]);
    const result = await gateway.call(buildExtractDecisionsInput(hesitantThread()), run);
    expect(result.status === 'failed' && result.reason).toBe('missing_fixture');
    expect(provider.requests).toHaveLength(1);
    expect(ledger.rows[0]?.state).toBe('settled');
    expect(ledger.rows[0]?.settle).toMatchObject({ inputTokens: 0, outputTokens: 0, actualCost: 0, outcome: 'error' });
  });

  it.each(['timeout', 'transient'] as const)('a dispatched %s fails and leaves the reservation counted (V-23)', async (kind) => {
    const { gateway, ledger } = setup([{ error: new LlmProviderError(kind, true) }]);
    const result = await gateway.call(buildExtractDecisionsInput(hesitantThread()), run);
    expect(result.status === 'failed' && result.reason).toBe(kind);
    expect(ledger.rows[0]?.state).toBe('reserved');
  });

  it('an unknown error is treated as dispatched: the reservation stays counted', async () => {
    const { gateway, ledger } = setup([{ error: new Error('socket hang up') as never }]);
    const result = await gateway.call(buildExtractDecisionsInput(hesitantThread()), run);
    expect(result.status === 'failed' && result.reason).toBe('transient');
    expect(ledger.rows[0]?.state).toBe('reserved');
  });

  it('a call aborted before it starts makes no reservation and no provider call', async () => {
    const { gateway, provider, ledger } = setup([ok(VALID)]);
    const controller = new AbortController();
    controller.abort();
    const result = await gateway.call(buildExtractDecisionsInput(hesitantThread()), { ...run, signal: controller.signal });
    expect(result.status === 'failed' && result.reason).toBe('aborted');
    expect(provider.requests).toHaveLength(0);
    expect(ledger.rows).toHaveLength(0);
  });

  it('an input over the bounded input size fails before any reservation (design §9 item 8)', async () => {
    const tiny = loadLimits((l) => ({ ...l, llm: { ...l.llm, maxInputTokens: 50 } }));
    const { gateway, provider, ledger } = setup([ok(VALID)], { limits: tiny });
    const result = await gateway.call(buildExtractDecisionsInput(hesitantThread()), run);
    expect(result.status === 'failed' && result.reason).toBe('input_too_large');
    expect(provider.requests).toHaveLength(0);
    expect(ledger.rows).toHaveLength(0);
  });
});

describe('the concurrency limit (design §9 item 10)', () => {
  it('never has more than limits.concurrency.llm requests in flight', async () => {
    const { gateway, provider } = setup(() => ({ output: VALID, delayMs: 5 }));
    const threads = Array.from({ length: 12 }, (_, i) => hesitantThread(1_700_000_000 + i));
    const distinct = threads.map((t, i) => ({ messages: [{ ...t.messages[0]!, text: `${t.messages[0]!.text} #${i}` }, t.messages[1]!] }));
    const results = await Promise.all(distinct.map((t) => gateway.call(buildExtractDecisionsInput(t), run)));
    expect(results.every((r) => r.status === 'ok')).toBe(true);
    expect(provider.requests).toHaveLength(12);
    expect(provider.maxInFlight).toBe(limits.concurrency.llm);
  });
});

describe('logs carry IDs and counts only (design §11; WP3 acceptance)', () => {
  it('no prompt or output content reaches the log or the ledger', async () => {
    const canary = 'CANARY-7f3e-do-not-log';
    const consoleSpies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
    const outputCanary: LlmOutput<'extract_decisions'> = { candidates: [{ ...VALID.candidates[0]!, summary: `summary ${canary}` }] };
    const { gateway, events, ledger } = setup([ok(outputCanary), ok({ junk: canary }), ok({ junk: canary }), { error: new LlmProviderError('timeout', true, canary) }]);
    const thread = hesitantThread();
    const tainted = (i: number) => ({ messages: [{ ...thread.messages[0]!, text: `${canary} ${i}` }, thread.messages[1]!] });
    await gateway.call(buildExtractDecisionsInput(tainted(1)), run);
    await gateway.call(buildExtractDecisionsInput(tainted(2)), run);
    await gateway.call(buildExtractDecisionsInput(tainted(3)), run);
    await gateway.call(buildExtractDecisionsInput(tainted(1)), run);
    expect(events.length).toBeGreaterThan(0);
    expect(JSON.stringify(events)).not.toContain(canary);
    expect(JSON.stringify(ledger.calls)).not.toContain(canary);
    for (const spy of consoleSpies) expect(JSON.stringify(spy.mock.calls)).not.toContain(canary);
  });

  it('logs one event per attempt with its outcome and codes', async () => {
    const { gateway, events } = setup([ok(FORGED), ok(VALID)]);
    await gateway.call(buildExtractDecisionsInput(hesitantThread()), run);
    const attempts = events.filter((e) => e.event === 'llm.attempt');
    expect(attempts.map((e) => e.event === 'llm.attempt' && [e.attempt, e.outcome])).toEqual([
      [1, 'invalid'],
      [2, 'ok'],
    ]);
    expect(attempts[0]?.event === 'llm.attempt' && attempts[0].codes).toContain('unknown_id');
  });
});

// ── Regression tests for the independent review of wp3-llm ────────────────────────────────────────
describe('review fixes', () => {
  const explainOutput: LlmOutput<'explain_impact'> = { explanation: 'The component reads the renamed field.', next_actions: [], cited_ids: ['c1'] };

  it('#1 a realistically sized explain_impact (3 excerpts of ±10 lines) is sent, and its reservation covers the byte bound', async () => {
    const file = Array.from({ length: 300 }, (_, i) => `    const value${i} = account.profileSettings.someLongerFieldName${i} ?? fallbackValue;`).join('\n');
    const built = buildExplainImpactInput(
      {
        endpoint: { method: 'GET', path: '/accounts/{id}' },
        component: { name: 'AccountPanel' },
        pr: { number: 12, title: 'Rename fields in the account response' },
        changedElements: [{ ref: 'ce:0', kind: 'renamed_field', old: 'fullName', new: 'displayLabel' }],
        citations: [40, 120, 240].map((line, i) => ({ ref: `cit:${i}`, path: 'web/src/AccountPanel.tsx', startLine: line, endLine: line, content: file })),
        uncertainReads: [],
      },
      { excerptContextLines: rules.citations.excerptContextLines },
    );
    const { gateway, ledger } = setup([{ output: explainOutput, usage: { inputTokens: 1, outputTokens: 1 } }]);
    const result = await gateway.call(built, run);
    expect(result.status).toBe('ok');
    const prepared = gateway.prepare(built);
    const bytes = Buffer.byteLength(prepared.system) + Buffer.byteLength(JSON.stringify(prepared.input));
    expect(bytes).toBeGreaterThan(limits.llm.maxInputTokens); // the old one-token-per-byte cap refused this
    expect(ledger.rows[0]!.input.maxInputTokens).toBeGreaterThanOrEqual(bytes);
    expect(ledger.violations).toEqual([]);
  });

  it('#3 an abort while the provider never answers ends the call, frees the slot and leaves the reservation counted', async () => {
    const one = loadLimits((l) => ({ ...l, concurrency: { ...l.concurrency, llm: 1 } }));
    const { gateway, ledger } = setup([{ crash: true }, ok(VALID)], { limits: one });
    const controller = new AbortController();
    const stalled = gateway.call(buildExtractDecisionsInput(hesitantThread()), { ...run, signal: controller.signal });
    await new Promise((resolve) => setImmediate(resolve));
    controller.abort();
    const result = await stalled;
    expect(result.status === 'failed' && result.reason).toBe('aborted');
    expect(ledger.rows[0]?.state).toBe('reserved');
    const other = await gateway.call(buildExtractDecisionsInput(agreedThread()), run);
    expect(other.status).not.toBe('failed');
  });

  it('#4 a call in flight across clearCache() never fills the cache with its pre-reset output', async () => {
    const { gateway, provider } = setup(() => ({ output: VALID, delayMs: 20 }));
    const built = buildExtractDecisionsInput(hesitantThread());
    const inFlight = gateway.call(built, run);
    await new Promise((resolve) => setImmediate(resolve));
    gateway.clearCache();
    const result = await inFlight;
    expect(result.status === 'failed' && result.reason).toBe('aborted');
    const after = await gateway.call(built, run);
    expect(after.status === 'ok' && after.cached).toBe(false);
    expect(provider.requests).toHaveLength(2);
  });

  it('#5 concurrent calls with the same request key share one reservation and one dispatch', async () => {
    const { gateway, provider, ledger } = setup(() => ({ output: VALID, delayMs: 5 }));
    const [a, b] = await Promise.all([gateway.call(buildExtractDecisionsInput(hesitantThread()), run), gateway.call(buildExtractDecisionsInput(hesitantThread()), run)]);
    expect([a.status, b.status]).toEqual(['ok', 'ok']);
    expect(provider.requests).toHaveLength(1);
    expect(ledger.rows).toHaveLength(1);
  });

  it('#7 a failure on the retry keeps the first attempt’s validation codes', async () => {
    const { gateway } = setup([ok(FORGED), { error: new LlmProviderError('timeout', true) }]);
    const result = await gateway.call(buildExtractDecisionsInput(hesitantThread()), run);
    expect(result.status === 'failed' && result.reason).toBe('timeout');
    expect(result.status === 'failed' && result.errorCodes).toContain('unknown_id');
  });

  it('#9 cacheEntries: 0 disables the cache', async () => {
    const { gateway, provider } = setup([ok(VALID), ok(VALID)], { cacheEntries: 0 });
    const built = buildExtractDecisionsInput(hesitantThread());
    await gateway.call(built, run);
    await gateway.call(built, run);
    expect(provider.requests).toHaveLength(2);
  });
});
