// The fixture provider (plan §10 step 6; PC §4.11; INV-10, INV-11): replays hand-written outputs from
// fixtures/llm/<task>/<requestKey>.json, looked up by the request's key only (C11, INV-25). A missing
// fixture is an LLM failure. The planted variants 5a and 5b (fixtures/variants/<v>.json) override
// outputs here and nowhere else. Each call waits the configured latency (A-6), and reports no token
// usage, since nothing is spent.
//
// It does no file I/O (INV-30): the composition root reads fixtures/ and passes the parsed files to
// indexLlmFixtures(). llm/ can't import sources/, so the fixture-control link (faults, barriers,
// call counters) is the structural `onCall` hook, which the composition root or the golden harness
// adapts from FixtureControl.
import type { LlmTask, Variant } from '#shared/enums.ts';
import { llmFixtureSchema, variantFixtureSchema, type LlmFixture } from '#shared/fixtures/llm.ts';
import { LLM_TASKS } from '#shared/enums.ts';
import { delay } from '../delay.ts';
import { LlmProviderError, type LlmProvider } from './provider.ts';

export interface FixtureFile {
  /** Relative to fixtures/: `llm/<task>/<requestKey>.json` or `variants/<5a|5b>.json`. */
  readonly path: string;
  /** The parsed JSON. */
  readonly content: unknown;
}

export interface LlmFixtureSet {
  readonly base: ReadonlyMap<string, LlmFixture>;
  readonly variants: ReadonlyMap<'5a' | '5b', ReadonlyMap<string, LlmFixture>>;
}

const BASE_PATH = new RegExp(`^llm/(${LLM_TASKS.join('|')})/([0-9a-f]{64})\\.json$`);
const VARIANT_PATH = /^variants\/(5a|5b)\.json$/;

/** Validates every fixture file and indexes it by request key; throws once, listing every problem. */
export function indexLlmFixtures(files: readonly FixtureFile[]): LlmFixtureSet {
  const problems: string[] = [];
  const base = new Map<string, LlmFixture>();
  const variants = new Map<'5a' | '5b', Map<string, LlmFixture>>();

  for (const file of files) {
    const baseMatch = BASE_PATH.exec(file.path);
    const variantMatch = VARIANT_PATH.exec(file.path);
    if (baseMatch) {
      const parsed = llmFixtureSchema.safeParse(file.content);
      if (!parsed.success) {
        problems.push(`${file.path}: not an LLM fixture (${parsed.error.issues.map((i) => i.path.join('.') || i.code).join(', ')})`);
        continue;
      }
      const fixture = parsed.data;
      if (fixture.task !== baseMatch[1]) problems.push(`${file.path}: task is ${fixture.task}, but the file is under ${baseMatch[1]}/`);
      else if (fixture.requestKey !== baseMatch[2]) problems.push(`${file.path}: requestKey ${fixture.requestKey} differs from the file name`);
      else if (base.has(fixture.requestKey)) problems.push(`${file.path}: duplicate requestKey`);
      else base.set(fixture.requestKey, fixture);
    } else if (variantMatch) {
      const parsed = variantFixtureSchema.safeParse(file.content);
      if (!parsed.success) {
        problems.push(`${file.path}: not a variant fixture (${parsed.error.issues.map((i) => i.path.join('.') || i.code).join(', ')})`);
        continue;
      }
      const name = variantMatch[1] as '5a' | '5b';
      if (parsed.data.variant !== name) problems.push(`${file.path}: variant is ${parsed.data.variant}, but the file is named ${name}`);
      else if (variants.has(name)) problems.push(`${file.path}: duplicate variant file`);
      else {
        const overrides = new Map<string, LlmFixture>();
        for (const o of parsed.data.overrides) {
          if (overrides.has(o.requestKey)) problems.push(`${file.path}: duplicate override for ${o.requestKey}`);
          overrides.set(o.requestKey, o);
        }
        variants.set(name, overrides);
      }
    } else {
      problems.push(`${file.path}: not an LLM fixture or variant path`);
    }
  }
  if (problems.length > 0) throw new Error(`invalid LLM fixtures:\n${problems.join('\n')}`);
  return { base, variants };
}

/** A fault the fixture-control layer injects into an LLM call (FixtureControl's `llm` fault kinds). */
export interface FixtureFault {
  readonly kind: 'timeout' | 'rate_limited' | 'transient' | 'invalid_output';
  readonly code: string;
}

export interface FixtureCall {
  readonly task: LlmTask;
  readonly requestKey: string;
  /** The request's signal, so a barrier can give up when the call is aborted. */
  readonly signal: AbortSignal;
}

export interface FixtureProviderOptions {
  readonly fixtures: LlmFixtureSet;
  /** The planted variant in force; it changes only through a reset, which also clears the gateway cache. */
  readonly variant: () => Variant;
  /** Configured latency (A-6): limits.fixture.latencyMs.llm; 0 in tests. */
  readonly latencyMs: number;
  /** Fixture-control hook, once per call: count it, hold it at a barrier, or return a fault to inject. */
  readonly onCall?: (call: FixtureCall) => FixtureFault | void | Promise<FixtureFault | void>;
}

export interface FixtureMiss {
  readonly task: LlmTask;
  readonly requestKey: string;
  readonly promptVersion: string;
  readonly model: string;
  /** The redacted input, for authoring the missing fixture (hand-written scenario content only). */
  readonly input: unknown;
}

export interface FixtureProvider extends LlmProvider {
  /** Requests that had no fixture, for the harness's "report keys" mode (plan §13.1). */
  misses(): readonly FixtureMiss[];
}

/** Whether a fault means the request reached the "model" (and so stays charged, V-23). */
const FAULT_DISPATCHED: Record<FixtureFault['kind'], boolean> = { timeout: true, invalid_output: true, rate_limited: false, transient: false };

export function createFixtureProvider(options: FixtureProviderOptions): FixtureProvider {
  const misses: FixtureMiss[] = [];

  return {
    name: 'fixture',
    misses: () => [...misses],
    async complete(request) {
      const started = performance.now();
      const fault = await options.onCall?.({ task: request.task, requestKey: request.requestKey, signal: request.signal });
      if (fault) throw new LlmProviderError(fault.kind, FAULT_DISPATCHED[fault.kind], `injected fixture fault ${fault.code}`);
      try {
        await delay(options.latencyMs, request.signal);
      } catch {
        throw new LlmProviderError('transient', false, 'aborted during the fixture latency');
      }

      const variant = options.variant();
      const override = variant === 'none' ? undefined : options.fixtures.variants.get(variant)?.get(request.requestKey);
      const fixture = override ?? options.fixtures.base.get(request.requestKey);
      if (!fixture || fixture.task !== request.task || fixture.promptVersion !== request.promptVersion || fixture.model !== request.model) {
        misses.push({ task: request.task, requestKey: request.requestKey, promptVersion: request.promptVersion, model: request.model, input: request.input });
        throw new LlmProviderError('missing_fixture', false, `no fixture for ${request.task}/${request.requestKey}`);
      }
      return { output: structuredClone(fixture.output), usage: { inputTokens: 0, outputTokens: 0 }, latencyMs: Math.round(performance.now() - started) };
    },
  };
}
