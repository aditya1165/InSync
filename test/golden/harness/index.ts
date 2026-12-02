// The golden harness (plan §13.2): the whole app in-process from the composition root in fixture mode,
// with in-memory SQLite (or a temporary database file), the fake clock, the fixture ports behind the
// fixture-control interface, the fixture or draft LLM provider, call counters and captured logs.
// Assertions use the item DTOs from queries/, the same ones the API returns. Test-only scenario changes
// go through the timeline API or scripted LLM outputs; nothing live is recorded (R2-13).
import type { FastifyInstance } from 'fastify';
import { createApplication } from '../../../server/main.ts';
import { createFakeClock } from '../../../server/sources/clock.ts';
import type { LlmLogEvent } from '../../../server/llm/gateway.ts';
import type { PromptSet } from '../../../server/llm/prompts/index.ts';
import { ACCESS_CODE, ADMIN_CODE } from '../../api/harness.ts';
import { DraftLlmProvider } from './draftProvider.ts';
import type { LimitsConfig, RulesConfig } from '#shared/config.ts';
import type { RunSnapshot } from '#shared/dto/runs.ts';
import type { LlmTask, Variant } from '#shared/enums.ts';
import type { HumanCommands, HumanContext } from '../../../server/commands/human-api.ts';
import type { Queries } from '../../../server/queries/api.ts';
import type { FixtureControl } from '../../../server/sources/fixture/control.ts';
import { fixturePersonas, loadLlmDrafts, loadScenario, tasksOf, type RecordedLlmCall, type Scenario } from '../../../scripts/fixture-tools.ts';

/** The fake clock at reset unless a test says otherwise. Fixture times are offsets from it. */
export const DEFAULT_RESET_AT = '2026-11-30T09:00:00.000Z';

export interface HarnessOptions {
  /** Default 'none'. */
  readonly variant?: Variant;
  /** The facilitator's study persona lock; default none (persona selection). */
  readonly studyPersona?: string | null;
  /**
   * 'fixture' (default): WP3's fixture provider replays fixtures/llm by requestKey, the merge gate.
   * 'drafts': the DraftLlmProvider answers from fixtures/llm-drafts and records every call (report keys).
   */
  readonly llm?: 'fixture' | 'drafts';
  /** The fake clock at reset; default DEFAULT_RESET_AT (E-9 moves it 30 days later). */
  readonly resetAt?: string;
  /** Adjust limits.json for a test (page cap, known-thread budget, judging cap, TTL, spend cap). */
  readonly limits?: (defaults: LimitsConfig) => LimitsConfig;
  readonly rules?: (defaults: RulesConfig) => RulesConfig;
  readonly prompts?: (defaults: PromptSet) => PromptSet;
  /** A database file for restart and canary tests; default in-memory. */
  readonly databaseFile?: string;
}

/** A test-only LLM answer, used before the fixture provider (e.g. after a timeline mutation). */
export interface ScriptedLlmOutput {
  readonly task: LlmTask;
  readonly match: (input: unknown) => boolean;
  readonly output: unknown | ((input: unknown) => unknown);
  /** How many matching calls it answers; default unlimited. */
  readonly times?: number;
}

export interface HarnessLlm {
  /** Every request the provider received since the last clear(), with its real requestKey. */
  calls(): readonly RecordedLlmCall[];
  outcomes(): readonly LlmLogEvent[];
  script(entry: ScriptedLlmOutput): void;
  clear(): void;
}

/** A run that hasn't finished yet, for barrier tests (plan §13.2; Tier D). */
export interface RunHandle {
  readonly runId: string;
  snapshot(): RunSnapshot;
  finished(): Promise<RunSnapshot>;
}

export interface GoldenHarness {
  readonly app: FastifyInstance;
  readonly scenario: Scenario;
  /** Timeline mutations, faults, barriers, call counters and the fake clock (WP0's fixture control). */
  readonly control: FixtureControl;
  /** The item DTO projections the API returns. */
  readonly queries: Queries;
  readonly human: HumanCommands;
  readonly llm: HarnessLlm;
  readonly logs: { lines(): readonly string[]; clear(): void };
  readonly databaseFile: string | null;
  epoch(): number;
  /** A human-command context for a persona at the current epoch. */
  ctx(personaId: string): HumanContext;
  /** The facilitator's reset: epoch + 1, app tables cleared, the fixture baseline loaded. */
  reset(options?: { variant?: Variant; studyPersona?: string | null }): Promise<void>;
  catchup(personaId: string, taskId: number, options?: { since?: string }): Promise<RunSnapshot>;
  startCatchup(personaId: string, taskId: number, options?: { since?: string }): Promise<RunHandle>;
  scan(personaId: string, options?: { since?: string }): Promise<RunSnapshot>;
  startScan(personaId: string, options?: { since?: string }): Promise<RunHandle>;
  /** POST /api/assessments/retry for one pair (explain/retry run). */
  retry(personaId: string, input: { prNumber: number; componentId: string; taskId: number; runId: string }): Promise<RunSnapshot>;
  /** Drops every in-memory structure (runs, continuations, caches) and keeps the database. */
  restart(policy?: Pick<HarnessOptions, 'limits' | 'rules' | 'prompts'>): Promise<void>;
  close(): Promise<void>;
}

export type HarnessFactory = (options?: HarnessOptions) => Promise<GoldenHarness>;

export const createGoldenHarness: HarnessFactory = async (options = {}) => {
  const scenario = loadScenario();
  const draft = options.llm === 'drafts' ? new DraftLlmProvider(scenario, loadLlmDrafts()) : null;
  const clock = createFakeClock(options.resetAt ?? DEFAULT_RESET_AT);
  const recorded: RecordedLlmCall[] = [];
  const outcomes: LlmLogEvent[] = [];
  const lines: string[] = [];
  const scripts: Array<{ entry: ScriptedLlmOutput; left: number }> = [];
  let policy = { limits: options.limits, rules: options.rules, prompts: options.prompts };
  const build = () => createApplication({
    databaseFile: options.databaseFile ?? ':memory:',
    clock, latency: false, variant: options.variant ?? 'none', studyPersonaId: options.studyPersona ?? null,
    ...(policy.limits ? { limits: policy.limits } : {}),
    ...(policy.rules ? { rules: policy.rules } : {}),
    ...(policy.prompts ? { prompts: policy.prompts } : {}),
    http: { accessCode: ACCESS_CODE, adminCode: ADMIN_CODE, cookieSecret: 'x'.repeat(40) },
    logStream: { write: (line) => lines.push(line) },
    llmLog: (event) => outcomes.push(event),
    provider: (fixture) => {
      const delegate = draft ?? fixture;
      return {
        name: delegate.name,
        async complete(request) {
          const variant = runtime.queries.getSettings().variant;
          recorded.push({ task: request.task, requestKey: request.requestKey, promptVersion: request.promptVersion, model: request.model, input: request.input, variant });
          const scripted = scripts.find(({ entry, left }) => left > 0 && entry.task === request.task && entry.match(request.input));
          if (scripted) {
            scripted.left--;
            const output = typeof scripted.entry.output === 'function' ? scripted.entry.output(request.input) : scripted.entry.output;
            return { output, usage: { inputTokens: 0, outputTokens: 0 }, latencyMs: 0 };
          }
          draft?.setVariant(variant);
          return delegate.complete(request);
        },
      };
    },
  });
  let runtime = build();
  await runtime.app.ready();
  function handle(personaId: string, result: ReturnType<typeof runtime.pipeline.startScan>): RunHandle {
    if (!result.ok) throw new Error(`Run admission failed (${result.code}): ${result.message}`);
    const { runId } = result.value;
    const snapshot = () => {
      const state = runtime.pipeline.snapshot(personaId, runId);
      if (!state) throw new Error(`Run ${runId} has no snapshot.`);
      return state;
    };
    return {
      runId, snapshot,
      async finished() {
        for (;;) {
          const state = snapshot();
          if (state.status !== 'running') return state;
          await new Promise<void>((resolve) => setImmediate(resolve));
        }
      },
    };
  }
  const harness: GoldenHarness = {
    get app() { return runtime.app; },
    scenario,
    get control() {
      const fixture = runtime.fixture;
      return { clock, timeline: fixture.timeline, faults: fixture.gate.faults, barriers: fixture.gate.barriers, counters: fixture.gate.counters };
    },
    get queries() { return runtime.queries; },
    get human() { return runtime.human; },
    llm: {
      calls: () => [...recorded],
      outcomes: () => [...outcomes],
      script: (entry) => scripts.push({ entry, left: entry.times ?? Infinity }),
      clear: () => { recorded.length = 0; outcomes.length = 0; },
    },
    logs: { lines: () => [...lines], clear: () => { lines.length = 0; } },
    databaseFile: options.databaseFile ?? null,
    epoch: () => runtime.queries.getSettings().epoch,
    ctx: (personaId) => ({ personaId, epoch: runtime.queries.getSettings().epoch }),
    async reset(input) {
      const current = runtime.queries.getSettings();
      const reset = runtime.admin.reset({
        mode: 'fixture', variant: input?.variant ?? current.variant,
        studyPersonaId: input?.studyPersona === undefined ? current.studyPersonaId : input.studyPersona,
      });
      if (!reset.ok) throw new Error(`Fixture reset failed (${reset.code}): ${reset.message}`);
    },
    async catchup(personaId, taskId, input) { return (await harness.startCatchup(personaId, taskId, input)).finished(); },
    async startCatchup(personaId, taskId, input) { return handle(personaId, runtime.pipeline.startCatchup(personaId, taskId, input?.since)); },
    async scan(personaId, input) { return (await harness.startScan(personaId, input)).finished(); },
    async startScan(personaId, input) { return handle(personaId, runtime.pipeline.startScan(personaId, input?.since)); },
    async retry(personaId, input) { return handle(personaId, runtime.pipeline.retryAssessment(personaId, input)).finished(); },
    async restart(next) {
      if (!options.databaseFile) throw new Error('Restart requires a file database.');
      await runtime.app.close();
      policy = { ...policy, ...next };
      runtime = build();
      await runtime.app.ready();
    },
    close: () => runtime.app.close(),
  };
  return harness;
};

/** Variants the report-keys run covers (5b joined with the approved UD-30 amendment, plan §13.0). */
export const REPORT_KEYS_VARIANTS: readonly Variant[] = ['none', '5a', '5b'];

/**
 * Report keys (plan §13.1): run the base scenario once per variant with the draft provider and return
 * every recorded call; `node scripts/fixture-tools.ts materialize <file>` then writes fixtures/llm and
 * fixtures/variants named by the real request keys. Each run order starts with a fresh baseline.
 */
export async function reportKeys(create: HarnessFactory, verify?: (harness: GoldenHarness) => void): Promise<RecordedLlmCall[]> {
  const scenario = loadScenario();
  const tasks = fixturePersonas().flatMap((p) => tasksOf(scenario, p.id).map((task) => ({ persona: p.id, task })));
  const scanner = fixturePersonas()[0]!.id;
  const calls: RecordedLlmCall[] = [];
  for (const variant of REPORT_KEYS_VARIANTS) {
    for (const scanFirst of [false, true]) {
      const harness = await create({ variant, llm: 'drafts' });
      try {
        if (!scanFirst) for (const { persona, task } of tasks) await harness.catchup(persona, task);
        await harness.scan(scanner);
        for (const { persona, task } of tasks) await harness.catchup(persona, task);
        verify?.(harness);
        calls.push(...harness.llm.calls());
      } finally {
        await harness.close();
      }
    }
  }
  return calls;
}
