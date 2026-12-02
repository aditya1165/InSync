// §14.37, unit half (R2-12, V-23, INV-31): against an in-memory fake of WP0's SpendCommands, racing
// requests near the cap never push settled + outstanding above it; the reservation is max tokens ×
// price; a retry reserves separately; a refusal makes zero provider calls; a crash after dispatch
// leaves the reservation counted against its own day. The same properties against WP4's real ledger
// are in test/commands/spend-gateway.test.ts.
import { describe, expect, it } from 'vitest';
import type { LlmOutput } from '#shared/llm/schemas.ts';
import { createLlmGateway } from '../../../server/llm/gateway.ts';
import { buildExtractDecisionsInput } from '../../../server/llm/inputs/extractDecisions.ts';
import { createFakeProvider, type FakeStep } from '../../../server/llm/providers/fake.ts';
import { createFakeLedger, hesitantThread, loadLimits, loadRules, worstCase } from './helpers.ts';

const rules = loadRules();
const limits = loadLimits();
const MODEL = limits.llm.model.fixture;
const run = { runId: null };
const WORST = worstCase(limits, 'extract_decisions');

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

function setup(capUsd: number, script: FakeStep[] | ((r: never, i: number) => FakeStep), day?: () => string) {
  const provider = createFakeProvider(script as never);
  const ledger = createFakeLedger({ capUsd, ...(day ? { day } : {}) });
  const gateway = createLlmGateway({ provider, spend: ledger, model: MODEL, limits, rules });
  return { provider, ledger, gateway };
}

describe('the spend cap (§14.37 unit half)', () => {
  it('racing requests near the cap never push settled + outstanding above it, and only reserved attempts are dispatched', async () => {
    // Room for exactly 3 worst-case attempts; each one actually costs far less than its reservation.
    const { provider, ledger, gateway } = setup(WORST * 3.5, () => ({ output: VALID, usage: { inputTokens: 10, outputTokens: 5 }, delayMs: 5 }));
    const results = await Promise.all(threads(10).map((b) => gateway.call(b, run)));
    expect(ledger.violations).toEqual([]);
    const reserved = ledger.rows.length;
    expect(provider.requests).toHaveLength(reserved);
    expect(results.filter((r) => r.status === 'ok')).toHaveLength(reserved);
    expect(results.filter((r) => r.status === 'budget_paused')).toHaveLength(10 - reserved);
    expect(reserved).toBeGreaterThanOrEqual(3);
    expect(ledger.committed('2026-11-29')).toBeLessThanOrEqual(WORST * 3.5);
  });

  it('reserves max tokens × price, then settles the actual usage', async () => {
    const { ledger, gateway } = setup(10, [{ output: VALID, usage: { inputTokens: 300, outputTokens: 20 } }]);
    await gateway.call(threads(1)[0]!, run);
    const row = ledger.rows[0]!;
    expect(row.input.reservedMaxCost).toBeCloseTo(WORST, 12);
    expect(row.settle!.actualCost).toBeLessThan(row.input.reservedMaxCost);
  });

  it('maximum output: an attempt that uses every token it may still settles within its reservation', async () => {
    const max = { inputTokens: limits.llm.maxInputTokens, outputTokens: limits.llm.maxOutputTokens.extract_decisions };
    const { ledger, gateway } = setup(WORST, [{ output: VALID, usage: max }]);
    const result = await gateway.call(threads(1)[0]!, run);
    expect(result.status).toBe('ok');
    expect(ledger.rows[0]!.settle!.actualCost).toBeCloseTo(WORST, 12);
    expect(ledger.violations).toEqual([]);
  });

  it('a retry reserves separately', async () => {
    const { ledger, gateway } = setup(10, [{ output: FORGED }, { output: VALID }]);
    await gateway.call(threads(1)[0]!, run);
    expect(ledger.rows).toHaveLength(2);
    expect(new Set(ledger.rows.map((r) => r.id)).size).toBe(2);
    expect(ledger.rows.every((r) => Math.abs(r.input.reservedMaxCost - WORST) < 1e-12)).toBe(true);
  });

  it('a retry refused by the cap ends budget_paused after one provider call', async () => {
    const { provider, gateway } = setup(WORST * 1.5, [{ output: FORGED, usage: { inputTokens: limits.llm.maxInputTokens, outputTokens: limits.llm.maxOutputTokens.extract_decisions } }, { output: VALID }]);
    const result = await gateway.call(threads(1)[0]!, run);
    expect(result.status).toBe('budget_paused');
    expect(provider.requests).toHaveLength(1);
  });

  it('a refusal makes zero provider calls', async () => {
    const { provider, ledger, gateway } = setup(WORST / 2, [{ output: VALID }]);
    const result = await gateway.call(threads(1)[0]!, run);
    expect(result.status).toBe('budget_paused');
    expect(provider.requests).toHaveLength(0);
    expect(ledger.rows).toHaveLength(0);
  });

  it('a crash after dispatch leaves the reservation counted against its own day, across a restart', async () => {
    let today = '2026-11-29';
    const { provider, ledger, gateway } = setup(WORST * 1.5, [{ crash: true }], () => today);
    void gateway.call(threads(1)[0]!, run); // the process "dies" with this attempt in flight
    await new Promise((resolve) => setImmediate(resolve));
    expect(provider.requests).toHaveLength(1);
    expect(ledger.outstanding('2026-11-29')).toHaveLength(1);

    // Restart: a new gateway on the same ledger. The ambiguous attempt still counts for its day.
    const restarted = createLlmGateway({ provider: createFakeProvider([{ output: VALID }]), spend: ledger, model: MODEL, limits, rules });
    expect((await restarted.call(threads(2)[1]!, run)).status).toBe('budget_paused');

    // The next day it no longer blocks, and it stays charged to the day it was dispatched.
    today = '2026-11-30';
    expect((await restarted.call(threads(2)[1]!, run)).status).toBe('ok');
    expect(ledger.outstanding('2026-11-29')).toHaveLength(1);
    expect(ledger.rows.filter((r) => r.state === 'settled').map((r) => r.settle?.ledgerId)).not.toContain(ledger.outstanding('2026-11-29')[0]!.id);
    expect(ledger.violations).toEqual([]);
  });

  // The same properties against the real ledger: test/commands/spend-gateway.test.ts.
});
