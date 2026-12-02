// The fixture provider (plan §10 step 6) and §14.16: the cache, the fixtures and the variants resolve
// through the same requestKey (C11, INV-25). A missing fixture is an LLM failure (PC §4.11); variants
// 5a and 5b override outputs only here (INV-11); configured latency (A-6). The synthetic fixtures live
// in test/unit/llm/fixtures/ in the frozen format of shared/fixtures/llm.ts.
import { describe, expect, it } from 'vitest';
import type { Variant } from '#shared/enums.ts';
import { createLlmGateway } from '../../../server/llm/gateway.ts';
import { buildExtractDecisionsInput } from '../../../server/llm/inputs/extractDecisions.ts';
import { buildJudgeLinkInput } from '../../../server/llm/inputs/judgeLink.ts';
import { createFixtureProvider, indexLlmFixtures, type FixtureFault, type FixtureFile, type FixtureProviderOptions } from '../../../server/llm/providers/fixture.ts';
import { LlmProviderError, type LlmRequest } from '../../../server/llm/providers/provider.ts';
import { agreedThread, createFakeLedger, hesitantThread, loadLimits, loadRules, loadTestFixtureFiles, wrongPairSource } from './helpers.ts';

const rules = loadRules();
const limits = loadLimits();
const MODEL = limits.llm.model.fixture;
const run = { runId: null };
const files = loadTestFixtureFiles();
const fixtures = indexLlmFixtures(files);

function setup(over: Partial<FixtureProviderOptions> = {}, initial: Variant = 'none') {
  let variant: Variant = initial;
  const provider = createFixtureProvider({ fixtures, variant: () => variant, latencyMs: 0, ...over });
  const ledger = createFakeLedger({ capUsd: limits.spend.dailyCapUsd });
  const gateway = createLlmGateway({ provider, spend: ledger, model: MODEL, limits, rules });
  return { provider, ledger, gateway, setVariant: (v: Variant) => (variant = v) };
}

const hesitant = () => buildExtractDecisionsInput(hesitantThread());
const wrongPair = () => buildJudgeLinkInput(wrongPairSource(), { maxDecisions: rules.llmOutput.judgeLinkMaxDecisions });

describe('§14.16: one requestKey for the cache, the fixtures and the variants (C11, INV-25)', () => {
  it('the gateway’s key names the fixture file, the variant override and the cache entry', async () => {
    const { gateway, setVariant } = setup();
    const key = gateway.prepare(hesitant()).requestKey;
    expect(files.map((f) => f.path)).toContain(`llm/extract_decisions/${key}.json`);
    expect(fixtures.base.get(key)?.requestKey).toBe(key);
    expect(fixtures.variants.get('5a')?.get(key)?.requestKey).toBe(key);

    const first = await gateway.call(hesitant(), run);
    expect(first.status === 'ok' && first.requestKey).toBe(key);
    const cached = await gateway.call(hesitant(), run);
    expect(cached.status === 'ok' && cached.cached && cached.requestKey).toBe(key);

    gateway.clearCache();
    setVariant('5a');
    const planted = await gateway.call(hesitant(), run);
    expect(planted.status === 'ok' && planted.requestKey).toBe(key);
  });

  it('every synthetic fixture file is named by the key the current builders, prompts and model produce', () => {
    const { gateway } = setup();
    const keys = [gateway.prepare(hesitant()).requestKey, gateway.prepare(wrongPair()).requestKey];
    expect([...fixtures.base.keys()].sort()).toEqual([...keys].sort());
  });
});

describe('replay', () => {
  it('returns the base fixture output when no variant is set', async () => {
    const { gateway } = setup();
    const result = await gateway.call(hesitant(), run);
    expect(result.status).toBe('ok');
    if (result.status === 'ok') expect(result.output.candidates[0]?.status).toBe('unresolved');
  });

  it('reports no token usage, so fixture mode never accumulates spend', async () => {
    const { gateway, ledger } = setup();
    await gateway.call(hesitant(), run);
    expect(ledger.rows[0]?.settle).toMatchObject({ inputTokens: 0, outputTokens: 0, actualCost: 0, outcome: 'ok' });
  });

  it('returns a copy: mutating a response never changes the fixture', async () => {
    const { provider } = setup();
    const { gateway } = setup();
    const prepared = gateway.prepare(hesitant());
    const request = { ...prepared, schema: {}, maxOutputTokens: 400, signal: new AbortController().signal } as LlmRequest;
    const a = (await provider.complete(request)).output as { candidates: Array<{ summary: string }> };
    a.candidates[0]!.summary = 'changed';
    const b = (await provider.complete(request)).output as { candidates: Array<{ summary: string }> };
    expect(b.candidates[0]!.summary).not.toBe('changed');
  });
});

describe('variants override outputs only in the fixture provider (INV-11)', () => {
  it('5a: the hesitant thread is read as likely_agreed, citing the second author’s reply, and passes validation (§14.5 unit half)', async () => {
    const { gateway } = setup({}, '5a');
    const built = hesitant();
    const result = await gateway.call(built, run);
    expect(result.status).toBe('ok');
    if (result.status === 'ok') {
      const c = result.output.candidates[0]!;
      expect(c.status).toBe('likely_agreed');
      expect(c.agreement_msg_ids).toEqual(['m2']);
      expect(built.pseudonyms.get(built.input.thread.messages[1]!.author)).not.toBe(built.pseudonyms.get('M1'));
      expect(result.notes).toEqual([]);
    }
  });

  it('5b: the wrong pair is judged implements and passes validation (§14.22 unit half)', async () => {
    const none = await setup().gateway.call(wrongPair(), run);
    expect(none.status === 'ok' && none.output.judgments[0]?.agreement).toBe('unrelated');
    const planted = await setup({}, '5b').gateway.call(wrongPair(), run);
    expect(planted.status).toBe('ok');
    if (planted.status === 'ok') expect(planted.output.judgments[0]?.agreement).toBe('implements');
  });

  it('a variant without an override for a key falls back to the base fixture', async () => {
    const result = await setup({}, '5b').gateway.call(hesitant(), run);
    expect(result.status === 'ok' && result.output.candidates[0]?.status).toBe('unresolved');
  });
});

describe('a missing fixture is an LLM failure (PC §4.11)', () => {
  it('fails the call, spends nothing and records the miss for the "report keys" mode (plan §13.1)', async () => {
    const { gateway, provider, ledger } = setup();
    const built = buildExtractDecisionsInput(agreedThread());
    const result = await gateway.call(built, run);
    expect(result.status === 'failed' && result.reason).toBe('missing_fixture');
    expect(ledger.rows[0]?.settle).toMatchObject({ actualCost: 0, outcome: 'error' });
    const prepared = gateway.prepare(built);
    expect(provider.misses()).toEqual([{ task: 'extract_decisions', requestKey: prepared.requestKey, promptVersion: prepared.promptVersion, model: MODEL, input: prepared.input }]);
  });

  it('a fixture whose promptVersion or model disagrees with the request is not used', async () => {
    const base = files.find((f) => f.path.startsWith('llm/extract_decisions/'))!;
    for (const patch of [{ model: 'other-model' }, { promptVersion: 'extract_decisions@999' }]) {
      const stale = indexLlmFixtures([{ ...base, content: { ...(base.content as object), ...patch } }]);
      const { gateway } = setup({ fixtures: stale });
      const result = await gateway.call(hesitant(), run);
      expect(result.status === 'failed' && result.reason).toBe('missing_fixture');
    }
  });
});

describe('fixture-control hook (faults, barriers, call counts)', () => {
  it('is called once per provider call with the task and key', async () => {
    const calls: unknown[] = [];
    const { gateway } = setup({ onCall: (c) => void calls.push(c) });
    await gateway.call(hesitant(), run);
    await gateway.call(hesitant(), run); // cached: no provider call
    expect(calls).toEqual([expect.objectContaining({ task: 'extract_decisions', requestKey: gateway.prepare(hesitant()).requestKey })]);
  });

  it('#3 (review) the hook receives the request signal, and an abort ends a call held at a barrier that never opens', async () => {
    let seen: unknown;
    const { gateway, ledger } = setup({ onCall: (c) => ((seen = (c as { signal?: unknown }).signal), new Promise<void>(() => {})) });
    const controller = new AbortController();
    const pending = gateway.call(hesitant(), { ...run, signal: controller.signal });
    await new Promise((resolve) => setImmediate(resolve));
    expect(seen).toBe(controller.signal);
    controller.abort();
    const result = await pending;
    expect(result.status === 'failed' && result.reason).toBe('aborted');
    expect(ledger.rows[0]?.state).toBe('reserved');
  });

  it.each([
    ['timeout', true],
    ['rate_limited', false],
    ['transient', false],
  ] as const)('an injected %s fault surfaces as that provider error', async (kind, dispatched) => {
    const fault: FixtureFault = { kind, code: `fx_${kind}` };
    const { provider, gateway } = setup({ onCall: () => fault });
    const prepared = gateway.prepare(hesitant());
    const error = await provider.complete({ ...prepared, schema: {}, maxOutputTokens: 1, signal: new AbortController().signal }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(LlmProviderError);
    expect((error as LlmProviderError).kind).toBe(kind);
    expect((error as LlmProviderError).dispatched).toBe(dispatched);
  });

  it('an invalid_output fault twice makes the call fail after exactly two attempts (§14.73 unit half)', async () => {
    let n = 0;
    const { gateway } = setup({ onCall: () => (++n <= 2 ? { kind: 'invalid_output', code: 'fx_invalid' } : undefined) });
    const result = await gateway.call(hesitant(), run);
    expect(result.status === 'failed' && result.reason).toBe('invalid_output');
    expect(n).toBe(2);
    expect((await gateway.call(hesitant(), run)).status).toBe('ok'); // Retry calls the model again
  });

  it('a barrier in the hook holds the call until released', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const { gateway } = setup({ onCall: () => gate });
    let done = false;
    const pending = gateway.call(hesitant(), run).then(() => (done = true));
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(done).toBe(false);
    release();
    await pending;
    expect(done).toBe(true);
  });
});

describe('configured latency (A-6)', () => {
  it('delays each call by latencyMs', async () => {
    const { gateway } = setup({ latencyMs: 40 });
    const started = performance.now();
    await gateway.call(hesitant(), run);
    expect(performance.now() - started).toBeGreaterThanOrEqual(35);
  });

  it('an abort during the delay ends the call without a dispatch', async () => {
    const { provider, gateway } = setup({ latencyMs: 1_000 });
    const controller = new AbortController();
    const prepared = gateway.prepare(hesitant());
    const pending = provider.complete({ ...prepared, schema: {}, maxOutputTokens: 1, signal: controller.signal }).catch((e: unknown) => e);
    controller.abort();
    const error = await pending;
    expect(error).toBeInstanceOf(LlmProviderError);
    expect((error as LlmProviderError).dispatched).toBe(false);
  });
});

describe('indexLlmFixtures validates the fixture tree at boot', () => {
  const base = files.find((f) => f.path.startsWith('llm/extract_decisions/'))!;
  const variant = files.find((f) => f.path === 'variants/5a.json')!;
  const rename = (f: FixtureFile, path: string): FixtureFile => ({ ...f, path });
  const edit = (f: FixtureFile, patch: Record<string, unknown>): FixtureFile => ({ ...f, content: { ...(f.content as object), ...patch } });

  it('accepts the synthetic tree', () => {
    expect(fixtures.base.size).toBe(2);
    expect([...fixtures.variants.keys()].sort()).toEqual(['5a', '5b']);
  });

  it.each([
    ['a file named for another key', () => [rename(base, `llm/extract_decisions/${'0'.repeat(64)}.json`)]],
    ['a file under another task', () => [rename(base, base.path.replace('extract_decisions', 'judge_link'))]],
    ['content that is not the frozen format', () => [edit(base, { note: '' })]],
    ['the same key twice', () => [base, { ...base }]],
    ['a path outside llm/ and variants/', () => [rename(base, 'notes/readme.json')]],
    ['a variant file named for another variant', () => [rename(variant, 'variants/5b.json')]],
  ])('rejects %s', (_case, make) => {
    expect(() => indexLlmFixtures(make())).toThrow();
  });
});
