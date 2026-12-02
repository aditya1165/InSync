// The only commands llm/ may call (design §3: reserveSpend, settleSpend; R2-12, INV-31).
import type { Clock } from '#shared/clock.ts';
import type { LlmTask } from '#shared/enums.ts';
import type { Store } from '../store/db.ts';
import { fail, runCommand, SYSTEM } from './core.ts';
import type { CommandResult } from './result.ts';

export interface ReserveSpendInput {
  readonly runId: string | null;
  readonly purpose: LlmTask;
  readonly model: string;
  readonly maxInputTokens: number;
  readonly maxOutputTokens: number;
  /** Worst case: max tokens × price; a retry is a separate attempt (design §9 item 8). */
  readonly reservedMaxCost: number;
}

/** Refused (zero provider calls) when settled + outstanding + this reservation would exceed the cap. */
export type ReserveSpendResult = { readonly reserved: true; readonly ledgerId: number } | { readonly reserved: false; readonly reason: 'daily_cap' };

export interface SettleSpendInput {
  readonly ledgerId: number;
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly actualCost: number;
  readonly latencyMs: number;
  readonly outcome: 'ok' | 'invalid' | 'error';
}

export interface SpendCommands {
  reserveSpend(input: ReserveSpendInput): CommandResult<ReserveSpendResult>;
  settleSpend(input: SettleSpendInput): CommandResult<void>;
}

export function createSpendCommands(store: Store, clock: Clock): SpendCommands {
  // The ledger is an ops table: no epoch fence and no audit row; it survives resets (INV-18, V-23).
  const ops = <T>(body: Parameters<typeof runCommand<T>>[3]) => runCommand(store, clock, { actor: SYSTEM, epoch: null }, body);
  /** Money compared in whole micro-dollars, so float sums never tip a reservation over the cap. */
  const micros = (usd: number) => Math.round(usd * 1_000_000);
  return {
    reserveSpend: (input) =>
      ops((tx) => {
        if (!(input.maxInputTokens > 0 && input.maxOutputTokens > 0) || !(Number.isFinite(input.reservedMaxCost) && input.reservedMaxCost >= 0)) {
          fail('VALIDATION', 'A reservation needs positive token limits and a non-negative worst-case cost.');
        }
        // Atomic check-and-reserve: settled + outstanding + this worst case must stay within the cap (INV-31).
        const day = tx.now.slice(0, 10);
        const spent = tx.read.spendForDay(day);
        if (micros(spent.settledUsd + spent.reservedUsd) + micros(input.reservedMaxCost) > micros(tx.env.limits.spend.dailyCapUsd)) {
          return { reserved: false as const, reason: 'daily_cap' as const };
        }
        const ledgerId = tx.write.insertLedger({
          at: tx.now,
          day,
          run_id: input.runId,
          purpose: input.purpose,
          model: input.model,
          max_input_tokens: input.maxInputTokens,
          max_output_tokens: input.maxOutputTokens,
          reserved_max_cost: input.reservedMaxCost,
          state: 'reserved',
        });
        return { reserved: true as const, ledgerId };
      }),
    settleSpend: (input) =>
      ops((tx) => {
        const row = tx.read.getLedger(input.ledgerId) ?? fail('NOT_FOUND', `No ledger entry ${input.ledgerId}.`);
        if (row.state !== 'reserved') fail('VALIDATION', `Ledger entry ${row.id} is already ${row.state}.`);
        // The actual usage replaces the reservation; the entry keeps the day it was reserved on.
        tx.write.updateLedger(row.id, {
          state: 'settled',
          input_tokens: input.inputTokens,
          output_tokens: input.outputTokens,
          actual_cost: input.actualCost,
          latency_ms: input.latencyMs,
          outcome: input.outcome,
        });
      }),
  };
}
