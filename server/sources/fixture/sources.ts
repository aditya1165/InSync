// Assembles the fixture sources for the composition root (fixture mode) and the golden harness:
// world + gate + adapters, wrapped in the whitelist guards. createFixtureTestbed adds a fake clock and
// exposes the fixture-control interface (plan §6 step 6).
import type { SourceBlock } from '#shared/config.ts';
import { createFakeClock } from '../clock.ts';
import { createWhitelist, guardGitHubPort, guardSlackPort } from '../guards.ts';
import type { ClockPort, GitHubPort, SlackPort } from '../ports.ts';
import type { FakeClock, FixtureControl, TimelineControl } from './control.ts';
import { createFixtureGate, type FixtureGate, type FixtureLatency } from './gate.ts';
import { createFixtureGitHubPort } from './github.ts';
import { parseFixtureScenario, type FixtureScenario } from './scenario.ts';
import { createFixtureSlackPort } from './slack.ts';
import { createUrlBuilders } from '../urls.ts';
import { createFixtureWorld } from './world.ts';

export interface FixtureSourcesOptions {
  readonly scenario: FixtureScenario;
  /** The fixture block of config/sources.json: the whitelist. */
  readonly sources: SourceBlock;
  readonly clock: ClockPort;
  readonly resetAt: string;
  /** limits.slack.historyPageSize. */
  readonly historyPageSize: number;
  readonly threadPageSize?: number;
  /** limits.fixture.latencyMs (A-6); 0 in tests. */
  readonly latencyMs?: FixtureLatency;
  readonly concurrency?: Readonly<Record<'github' | 'slack', number>>;
}

export interface FixtureSources {
  /** Guarded: a non-whitelisted channel is refused with zero calls. */
  readonly slack: SlackPort;
  /** Guarded: created only for the whitelisted repo. */
  readonly github: GitHubPort;
  readonly gate: FixtureGate;
  readonly timeline: TimelineControl;
  readonly resetAt: string;
  /** Rebuilds the fixture world on a new reset time (study reset); faults, barriers and counters stay. */
  reset(resetAt: string): void;
}

export function createFixtureSources(options: FixtureSourcesOptions): FixtureSources {
  const scenario = parseFixtureScenario(options.scenario);
  const { repo } = scenario.github;
  if (repo.defaultBranch !== options.sources.github.defaultBranch) {
    throw new Error(`fixture repo default branch ${repo.defaultBranch} differs from config/sources.json (${options.sources.github.defaultBranch})`);
  }
  const whitelist = createWhitelist(options.sources);
  const urls = createUrlBuilders({ slackWorkspaceDomain: options.sources.slack.workspaceDomain, githubOwner: repo.owner, githubRepo: repo.name });
  const world = createFixtureWorld(scenario, { clock: options.clock, resetAt: options.resetAt, permalink: (channelId, ts) => urls.slackPermalink(channelId, ts) });
  const gate = createFixtureGate({ ...(options.latencyMs ? { latencyMs: options.latencyMs } : {}), ...(options.concurrency ? { concurrency: options.concurrency } : {}) });
  const github = guardGitHubPort({ owner: repo.owner, repo: repo.name }, whitelist, () => createFixtureGitHubPort(world, gate));
  const slack = guardSlackPort(
    createFixtureSlackPort(world, gate, {
      historyPageSize: options.historyPageSize,
      ...(options.threadPageSize === undefined ? {} : { threadPageSize: options.threadPageSize }),
    }),
    whitelist,
  );
  return {
    slack,
    github,
    gate,
    timeline: world.timeline,
    get resetAt() {
      return world.resetAt;
    },
    reset: (resetAt) => world.reset(resetAt),
  };
}

export interface FixtureTestbed extends FixtureSources {
  readonly clock: FakeClock;
  readonly control: FixtureControl;
}

/** Fixture sources on a fake clock that starts at `startAt`, which is also the first reset time. */
export function createFixtureTestbed(options: Omit<FixtureSourcesOptions, 'clock' | 'resetAt'> & { readonly startAt: string }): FixtureTestbed {
  const { startAt, ...rest } = options;
  const clock = createFakeClock(startAt);
  const sources = createFixtureSources({ ...rest, clock, resetAt: startAt });
  const control: FixtureControl = {
    timeline: sources.timeline,
    faults: sources.gate.faults,
    barriers: sources.gate.barriers,
    counters: sources.gate.counters,
    clock,
  };
  return {
    slack: sources.slack,
    github: sources.github,
    gate: sources.gate,
    timeline: sources.timeline,
    get resetAt() {
      return sources.resetAt;
    },
    reset: (resetAt) => sources.reset(resetAt),
    clock,
    control,
  };
}
