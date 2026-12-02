// Loading and validating a fixture scenario, and assembling the fixture sources (guards, reset).
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadFixtureScenario } from '../../../server/sources/fixture/load.ts';
import { FixtureScenarioError, parseFixtureScenario } from '../../../server/sources/fixture/scenario.ts';
import { createFixtureSources } from '../../../server/sources/fixture/sources.ts';
import { createFakeClock } from '../../../server/sources/clock.ts';
import { SlackSourceError } from '../../../server/sources/ports.ts';
import { CH, DAY_MS, REPO, ROOT, SOURCES, START, iso, ref, sha, syntheticScenario, ts, U } from './synthetic.ts';

const DIR = join(import.meta.dirname, 'synthetic-dir');

describe('loadFixtureScenario', () => {
  it('reads the scenario directory: channels, threads, repo, issues, PRs and file contents', () => {
    const scenario = loadFixtureScenario(DIR);
    expect(scenario.slack.channels.channels.map((c) => c.id)).toEqual([CH.alpha, CH.closed]);
    expect(scenario.slack.threads.map((t) => t.key).sort()).toEqual(['S1', 'S2']);
    expect(scenario.github.repo.name).toBe(REPO);
    expect(scenario.github.issues.issues.map((i) => i.number)).toEqual([1]);
    expect(scenario.github.prs.map((p) => p.number)).toEqual([5]);
    expect(scenario.github.mainFiles).toEqual({ 'web/lib/y.ts': 'export const y = 1;\n', 'web/x.ts': 'export const x = 1;\n' });
    expect(scenario.github.prFiles[5]).toEqual({ 'web/x.ts': 'export const x = 2;\n' });
  });

  it('a missing directory is an error', () => {
    expect(() => loadFixtureScenario(join(DIR, 'nope'))).toThrow();
  });
});

describe('parseFixtureScenario', () => {
  it('accepts a consistent scenario', () => {
    expect(() => parseFixtureScenario(syntheticScenario())).not.toThrow();
  });

  it('rejects a format violation', () => {
    const scenario = syntheticScenario();
    const bad = { ...scenario, slack: { ...scenario.slack, threads: [{ ...scenario.slack.threads[0]!, channelId: 'lowercase' }] } };
    expect(() => parseFixtureScenario(bad)).toThrow(FixtureScenarioError);
  });

  it('lists every cross-file problem', () => {
    const scenario = syntheticScenario();
    const threads = scenario.slack.threads.map((t) =>
      t.key === 'LONE'
        ? { ...t, channelId: CH.missing }
        : t.key === 'RECENT'
          ? { ...t, messages: [t.messages[0]!, { ...t.messages[1]!, id: ref(ROOT.recent - 1) }] }
          : t,
    );
    const prs = scenario.github.prs.map((p) => (p.number === 10 ? { ...p, number: 1 } : p));
    const bad = {
      slack: { ...scenario.slack, threads },
      github: {
        ...scenario.github,
        prs,
        prFiles: { ...scenario.github.prFiles, 1: scenario.github.prFiles[10]! },
        mainFiles: { ...scenario.github.mainFiles, 'web/widget.ts': 'changed\n' },
      },
    };
    let error: unknown;
    try {
      parseFixtureScenario(bad);
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(FixtureScenarioError);
    const problems = (error as FixtureScenarioError).problems.join('\n');
    expect(problems).toMatch(/LONE.*channel/i);
    expect(problems).toMatch(/RECENT.*reply/i);
    expect(problems).toMatch(/web\/widget\.ts.*blob/i);
    expect(problems).toMatch(/#1.*issue/i);
  });

  it('rejects a thread message that collides with another in the same channel', () => {
    const scenario = syntheticScenario();
    const extra = { key: 'COPY', channelId: CH.alpha, messages: [{ id: ref(ROOT.lone), user: U.one, text: 'x', editedAtOffsetMinutes: null, reactions: [] }] };
    expect(() => parseFixtureScenario({ ...scenario, slack: { ...scenario.slack, threads: [...scenario.slack.threads, extra] } })).toThrow(/collide|duplicate/i);
  });
});

describe('createFixtureSources', () => {
  const options = (overrides = {}) => ({
    scenario: syntheticScenario(),
    sources: SOURCES,
    clock: createFakeClock(START),
    resetAt: START,
    historyPageSize: 200,
    ...overrides,
  });

  it('wires guarded ports: a non-whitelisted channel is refused with zero calls', async () => {
    const sources = createFixtureSources(options());
    const error = await sources.slack.readThread(CH.closed, ts(ROOT.hidden), null).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(SlackSourceError);
    expect(sources.gate.counters.count('slack')).toBe(0);
    await expect(sources.slack.readThread(CH.alpha, ts(ROOT.recent), null)).resolves.toBeTruthy();
    expect(sources.gate.counters.count('slack')).toBe(1);
  });

  it('refuses a scenario repo that isn’t the whitelisted one, or a different default branch', () => {
    const scenario = syntheticScenario();
    expect(() => createFixtureSources(options({ scenario: { ...scenario, github: { ...scenario.github, repo: { ...scenario.github.repo, name: 'other' } } } }))).toThrow();
    expect(() => createFixtureSources(options({ sources: { ...SOURCES, github: { ...SOURCES.github, defaultBranch: 'trunk' } } }))).toThrow();
  });

  it('reset rebuilds the world on the new reset time and discards timeline mutations', async () => {
    const clock = createFakeClock(START);
    const sources = createFixtureSources(options({ clock }));
    sources.timeline.editPrBody({ number: 10, body: 'Edited.' });
    expect((await sources.github.getPull(10)).body).toBe('Edited.');
    const later = new Date(Date.parse(START) + 2 * DAY_MS).toISOString();
    clock.set(later);
    sources.reset(later);
    expect(sources.resetAt).toBe(later);
    expect((await sources.github.getPull(10)).body).not.toBe('Edited.');
    expect((await sources.github.getPull(10)).updatedAt).toBe(iso(-1 * 24 * 60, later));
    await expect(sources.slack.readThread(CH.alpha, ts(ROOT.recent, 0, later), null)).resolves.toBeTruthy();
    expect((await sources.github.getDefaultBranchHead()).sha).toBe(sha('0'));
  });
});
