// The fixture testbed on the synthetic scenario, for WP1's tests.
import { createFixtureTestbed, type FixtureTestbed } from '../../../server/sources/fixture/sources.ts';
import type { FixtureScenario } from '../../../server/sources/fixture/scenario.ts';
import type { FixtureLatency } from '../../../server/sources/fixture/gate.ts';
import { SOURCES, START, syntheticScenario } from './synthetic.ts';

export interface TestbedOptions {
  readonly scenario?: FixtureScenario;
  readonly historyPageSize?: number;
  readonly threadPageSize?: number;
  readonly startAt?: string;
  readonly latencyMs?: FixtureLatency;
}

export function makeTestbed(options: TestbedOptions = {}): FixtureTestbed {
  return createFixtureTestbed({
    scenario: options.scenario ?? syntheticScenario(),
    sources: SOURCES,
    historyPageSize: options.historyPageSize ?? 200,
    ...(options.threadPageSize === undefined ? {} : { threadPageSize: options.threadPageSize }),
    ...(options.latencyMs === undefined ? {} : { latencyMs: options.latencyMs }),
    startAt: options.startAt ?? START,
  });
}
