// §14.37, ledger half (R2-12, V-23, INV-31): the unit half (test/unit/llm/spend.test.ts) runs the LLM gateway
// against an in-memory fake of SpendCommands; these are the same race, maximum-output, retry and
// crash-after-dispatch properties against the real createSpendCommands on in-memory SQLite.
import { describe, expect, it } from 'vitest';
import type { LlmOutput } from '#shared/llm/schemas.ts';
import { createLlmGateway } from '../../server/llm/gateway.ts';
import { buildExtractDecisionsInput } from '../../server/llm/inputs/extractDecisions.ts';
import { createFakeProvider, type FakeStep } from '../../server/llm/providers/fake.ts';
import { hesitantThread, loadRules, worstCase } from '../unit/llm/helpers.ts';
import { harness } from './harness.ts';

const rules = loadRules();
const run = { runId: null };

const VALID: LlmOutput<'extract_decisions'> = {
  candidates: [{ proposal_msg_id: 'm1', summary: 'Add isVerified.', status: 'proposal', agreement_msg_ids: [], change_msg_ids: [], mentioned_identifiers: [] }],
};
const FORGED: LlmOutput<'extract_decisions'> = { candidates: [{ ...VALID.candidates[0]!, agreement_msg_ids: ['nope'] }] };

/** n distinct threads, so no call is a cache hit. */
const threads = (n: number) =>
  Array.from({ length: n }, (_, i) => {
    const t = hesitantThread();
    return buildExtractDecisionsInput({ messages: [{ ...t.messages[0]!, text: `${t.messages[0]!.text} (${i})` }, t.messages[1]!] });
  });

const limitsOf = () => harness().env.limits;

function setup(capFactor: number, script: FakeStep[] | ((r: never, i: number) => FakeStep)) {
  const h = harness();
  const limits = h.env.limits;
  const worst = worstCase(limits, 'extract_decisions');
  const capUsd = worst * capFactor;
  // The ledger reads the cap from the store's environment.
  (h.env as { limits: typeof limits }).limits = { ...limits, spend: { dailyCapUsd: capUsd } };
  const provider = createFakeProvider(script as never);
  const gateway = createLlmGateway({ provider, spend: h.spend, model: limits.llm.model.fixture, limits: h.env.limits, rules });
  return { h, provider, gateway, worst, capUsd, limits };
}

const ledger = (h: ReturnType<typeof harness>) => h.rows<{ id: number; day: string; state: string; reserved_max_cost: number; actual_cost: number | null }>('SELECT * FROM llm_ledger ORDER BY id');
const committed = (h: ReturnType<typeof harness>) => ledger(h).reduce((sum, r) => sum + (r.state === 'settled' ? (r.actual_cost ?? 0) : r.reserved_max_cost), 0);

describe('the spend cap against the real ledger (§14.37 ledger half)', () => {
  it('racing requests near the cap never push settled + outstanding above it, and only reserved attempts are dispatched', async () => {
    const { h, provider, gateway, capUsd } = setup(3.5, () => ({ output: VALID, usage: { inputTokens: 10, outputTokens: 5 }, delayMs: 5 }));
    const results = await Promise.all(threads(10).map((b) => gateway.call(b, run)));
    const reserved = ledger(h).length;
    expect(provider.requests).toHaveLength(reserved);
    expect(results.filter((r) => r.status === 'ok')).toHaveLength(reserved);
    expect(results.filter((r) => r.status === 'budget_paused')).toHaveLength(10 - reserved);
    expect(reserved).toBeGreaterThanOrEqual(3);
    expect(committed(h)).toBeLessThanOrEqual(capUsd + 1e-9);
  });

  it('maximum output: an attempt that uses every token it may still settles within its reservation', async () => {
    const max = { inputTokens: limitsOf().llm.maxInputTokens, outputTokens: limitsOf().llm.maxOutputTokens.extract_decisions };
    const { h, gateway, worst } = setup(1, [{ output: VALID, usage: max }]);
    expect((await gateway.call(threads(1)[0]!, run)).status).toBe('ok');
    const [row] = ledger(h);
    expect(row!.state).toBe('settled');
    expect(row!.actual_cost!).toBeCloseTo(worst, 12);
    expect(row!.actual_cost!).toBeLessThanOrEqual(row!.reserved_max_cost + 1e-12);
  });

  it('a retry reserves separately; a retry the cap refuses ends budget_paused after one provider call', async () => {
    const a = setup(10, [{ output: FORGED }, { output: VALID }]);
    await a.gateway.call(threads(1)[0]!, run);
    expect(ledger(a.h)).toHaveLength(2);

    const max = { inputTokens: limitsOf().llm.maxInputTokens, outputTokens: limitsOf().llm.maxOutputTokens.extract_decisions };
    const b = setup(1.5, [{ output: FORGED, usage: max }, { output: VALID }]);
    expect((await b.gateway.call(threads(1)[0]!, run)).status).toBe('budget_paused');
    expect(b.provider.requests).toHaveLength(1);
  });

  it('a refusal makes zero provider calls', async () => {
    const { h, provider, gateway } = setup(0.5, [{ output: VALID }]);
    expect((await gateway.call(threads(1)[0]!, run)).status).toBe('budget_paused');
    expect(provider.requests).toHaveLength(0);
    expect(ledger(h)).toHaveLength(0);
  });

  it('a crash after dispatch leaves the reservation counted against its own day, across a restart', async () => {
    const { h, provider, gateway, worst, limits } = setup(1.5, [{ crash: true }]);
    void gateway.call(threads(1)[0]!, run); // the process "dies" with this attempt in flight
    await new Promise((resolve) => setImmediate(resolve));
    expect(provider.requests).toHaveLength(1);
    const [stuck] = ledger(h);
    expect(stuck).toMatchObject({ state: 'reserved', day: h.clock.now().slice(0, 10) });
    expect(stuck!.reserved_max_cost).toBeCloseTo(worst, 12);

    // Restart: a new gateway on the same ledger; the ambiguous attempt still counts for its day.
    const restarted = createLlmGateway({ provider: createFakeProvider([{ output: VALID }]), spend: h.spend, model: limits.llm.model.fixture, limits: h.env.limits, rules });
    expect((await restarted.call(threads(2)[1]!, run)).status).toBe('budget_paused');

    // The next day it no longer blocks, and it stays charged to the day it was dispatched.
    h.clock.advance(24 * 60);
    expect((await restarted.call(threads(2)[1]!, run)).status).toBe('ok');
    expect(ledger(h).find((r) => r.id === stuck!.id)).toMatchObject({ state: 'reserved', day: stuck!.day });
  });
});
