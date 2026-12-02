// Shared helpers for the WP3 unit tests: the committed config, a synthetic thread and an in-memory fake
// of WP0's SpendCommands interface (the real ledger is WP4's; tests that need it are `[awaits WP4]`).
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { limitsConfigSchema, rulesConfigSchema, type LimitsConfig, type RulesConfig } from '#shared/config.ts';
import type { ReserveSpendInput, ReserveSpendResult, SettleSpendInput, SpendCommands } from '../../../server/commands/spend-api.ts';
import type { CommandResult } from '../../../server/commands/result.ts';
import type { ThreadSource } from '../../../server/llm/inputs/extractDecisions.ts';
import type { JudgeLinkSource } from '../../../server/llm/inputs/judgeLink.ts';
import type { FixtureFile } from '../../../server/llm/providers/fixture.ts';

const root = join(import.meta.dirname, '../../..');
const readJson = (path: string) => JSON.parse(readFileSync(path, 'utf8')) as unknown;

export const loadRules = (): RulesConfig => rulesConfigSchema.parse(readJson(join(root, 'config/rules.json')));

/** The committed limits with the test overrides plan A-6 asks for (no fixture latency in tests). */
export function loadLimits(patch: (limits: LimitsConfig) => LimitsConfig = (l) => l): LimitsConfig {
  const limits = limitsConfigSchema.parse(readJson(join(root, 'config/limits.json')));
  return patch({ ...limits, fixture: { latencyMs: { ...limits.fixture.latencyMs, llm: 0 } } });
}

/** Every file under test/unit/llm/fixtures, as the composition root would pass fixtures/ to indexLlmFixtures. */
export function loadTestFixtureFiles(): FixtureFile[] {
  const dir = join(import.meta.dirname, 'fixtures');
  const walk = (d: string): string[] =>
    readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : e.name.endsWith('.json') ? [join(d, e.name)] : []));
  return walk(dir).map((p) => ({ path: relative(dir, p).split('\\').join('/'), content: readJson(p) }));
}

// Synthetic Slack users (not the roster's): the proposer, a replier and a third person.
export const PROPOSER = 'UTEST00001';
export const REPLIER = 'UTEST00002';
export const THIRD = 'UTEST00003';
export const USER_IDS = [PROPOSER, REPLIER, THIRD];

/** A two-message thread shaped like the S-2 / 5a case: a proposal and a non-agreeing reply. */
export function hesitantThread(baseTs = 1_700_000_000): ThreadSource {
  return {
    messages: [
      {
        ts: `${baseTs}.000100`,
        user: PROPOSER,
        text: 'Proposal: add `isVerified` (boolean) to the GET /accounts/{id} response.',
        reactions: [{ name: 'eyes', users: [THIRD] }],
      },
      {
        ts: `${baseTs + 60}.000200`,
        user: REPLIER,
        text: `Maybe, but let's wait until <@${THIRD}> finishes the auth refactor.`,
        reactions: [],
      },
    ],
  };
}

/** A thread where someone other than the proposer clearly agrees. */
export function agreedThread(baseTs = 1_700_100_000): ThreadSource {
  return {
    messages: [
      { ts: `${baseTs}.000100`, user: REPLIER, text: 'Decision: rename `fullName` to `displayLabel` in GET /accounts/{id}.', reactions: [] },
      { ts: `${baseTs + 30}.000200`, user: PROPOSER, text: 'Agreed, ship both together.', reactions: [] },
    ],
  };
}

/** A decision and a PR that doesn't implement it, shaped like the 5b pair. */
export function wrongPairSource(): JudgeLinkSource {
  return {
    pr: { number: 7, title: 'Format order timestamps in the export', changedElements: [] },
    decisions: [
      {
        decisionId: 'DEC-4',
        summary: 'List endpoints return createdAt as an ISO 8601 UTC string.',
        messages: [
          { ts: '1700200000.000100', text: 'Decision: every list endpoint returns `createdAt` as an ISO 8601 UTC string.' },
          { ts: '1700200060.000200', text: '+1, agreed.' },
        ],
      },
    ],
  };
}

// ── In-memory ledger fake of WP0's SpendCommands ──────────────────────────────────────────────────
export interface LedgerRow {
  readonly id: number;
  readonly day: string;
  readonly input: ReserveSpendInput;
  state: 'reserved' | 'settled';
  settle?: SettleSpendInput;
}

export interface FakeLedger extends SpendCommands {
  readonly rows: LedgerRow[];
  /** Every argument the gateway passed, for content checks. */
  readonly calls: unknown[];
  /** Times the invariant settled + outstanding ≤ cap was broken (INV-31); must stay empty. */
  readonly violations: string[];
  committed(day: string): number;
  outstanding(day: string): LedgerRow[];
}

const EPSILON = 1e-12;

/** Atomic like WP4's ledger (one synchronous call = one transaction): refuses when settled + outstanding + this > cap. */
export function createFakeLedger(options: { capUsd: number; day?: () => string }): FakeLedger {
  const day = options.day ?? (() => '2026-11-29');
  const rows: LedgerRow[] = [];
  const calls: unknown[] = [];
  const violations: string[] = [];
  const committed = (d: string) =>
    rows.filter((r) => r.day === d).reduce((sum, r) => sum + (r.state === 'settled' ? (r.settle?.actualCost ?? 0) : r.input.reservedMaxCost), 0);
  const check = (d: string) => {
    if (committed(d) > options.capUsd + EPSILON) violations.push(`day ${d}: ${committed(d)} > ${options.capUsd}`);
  };
  return {
    rows,
    calls,
    violations,
    committed,
    outstanding: (d) => rows.filter((r) => r.day === d && r.state === 'reserved'),
    reserveSpend(input): CommandResult<ReserveSpendResult> {
      calls.push(input);
      const d = day();
      if (committed(d) + input.reservedMaxCost > options.capUsd + EPSILON) return { ok: true, value: { reserved: false, reason: 'daily_cap' } };
      const row: LedgerRow = { id: rows.length + 1, day: d, input, state: 'reserved' };
      rows.push(row);
      check(d);
      return { ok: true, value: { reserved: true, ledgerId: row.id } };
    },
    settleSpend(input): CommandResult<void> {
      calls.push(input);
      const row = rows.find((r) => r.id === input.ledgerId);
      if (!row || row.state !== 'reserved') return { ok: false, code: 'NOT_FOUND', message: `ledger row ${input.ledgerId}` };
      row.state = 'settled';
      row.settle = input;
      check(row.day);
      return { ok: true, value: undefined };
    },
  };
}

/** Worst-case cost of one attempt under the committed limits (design §9 item 8). */
export function worstCase(limits: LimitsConfig, task: keyof LimitsConfig['llm']['maxOutputTokens']): number {
  const { maxInputTokens, maxOutputTokens, pricePerMillionTokens: price } = limits.llm;
  return (maxInputTokens * price.input + maxOutputTokens[task] * price.output) / 1_000_000;
}
