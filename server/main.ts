import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Clock } from '#shared/clock.ts';
import { baselineSchema } from '#shared/baseline.ts';
import { limitsConfigSchema, rosterConfigSchema, rulesConfigSchema, sourcesConfigSchema, type LimitsConfig, type RosterConfig, type RulesConfig, type SourceBlock } from '#shared/config.ts';
import type { AppMode, Variant } from '#shared/enums.ts';
import { createAdminCommands, createHumanCommands } from './commands/human-api.ts';
import { createPipelineCommands } from './commands/pipeline-api.ts';
import { createSpendCommands } from './commands/spend-api.ts';
import { createApp, type AppConfig } from './http/app.ts';
import { createLlmGateway, type LlmLogEvent } from './llm/gateway.ts';
import { createLivePrompts, createPrompts, type PromptSet } from './llm/prompts/index.ts';
import { createFixtureProvider, indexLlmFixtures, type FixtureFile } from './llm/providers/fixture.ts';
import { createOpenAiProvider } from './llm/providers/openai.ts';
import { LlmProviderError, type LlmProvider } from './llm/providers/provider.ts';
import { createPipeline } from './pipeline/index.ts';
import { createQueries } from './queries/api.ts';
import { createRawCache, pullKey, threadKey } from './sources/cache.ts';
import { realClock } from './sources/clock.ts';
import { loadFixtureScenario } from './sources/fixture/load.ts';
import { createFixtureSources } from './sources/fixture/sources.ts';
import { createWhitelist } from './sources/guards.ts';
import { createLiveGitHubPort } from './sources/live/github.ts';
import { createLiveSlackPort } from './sources/live/slack.ts';
import type { GitHubPort, SlackPort } from './sources/ports.ts';
import { createUrlBuilders } from './sources/urls.ts';
import { openStore } from './store/db.ts';
import { assertVolumeMarker, databaseOnVolume } from './store/volume.ts';

const root = join(import.meta.dirname, '..');
const fixtures = join(root, 'fixtures');
const readJson = (path: string): unknown => JSON.parse(readFileSync(path, 'utf8'));
const readConfig = (name: string) => readJson(join(root, 'config', name));

function loadLlmFixtures(): FixtureFile[] {
  const files: FixtureFile[] = [];
  function walk(dir: string) {
    const fullPath = join(fixtures, dir);
    if (!existsSync(fullPath)) return;
    for (const entry of readdirSync(fullPath, { withFileTypes: true })) {
      const path = `${dir}/${entry.name}`;
      if (entry.isDirectory()) walk(path);
      else if (entry.isFile() && entry.name.endsWith('.json')) files.push({ path, content: readJson(join(fixtures, path)) });
    }
  }
  walk('llm');
  walk('variants');
  return files;
}

interface LiveServices {
  source: SourceBlock;
  identities: RosterConfig['identities']['fixture'];
  baseline: unknown;
  github: GitHubPort;
  slack: SlackPort;
  provider: LlmProvider;
  model: string;
  prices: LimitsConfig['llm']['pricePerMillionTokens'];
}

interface ApplicationOptions {
  databaseFile: string;
  clock?: Clock;
  limits?: (defaults: LimitsConfig) => LimitsConfig;
  rules?: (defaults: RulesConfig) => RulesConfig;
  prompts?: (defaults: PromptSet) => PromptSet;
  latency?: boolean;
  initialMode?: AppMode;
  live?: LiveServices;
  variant?: Variant;
  studyPersonaId?: string | null;
  provider?: (provider: LlmProvider) => LlmProvider;
  llmLog?: (event: LlmLogEvent) => void;
  http: Pick<AppConfig, 'accessCode' | 'adminCode' | 'cookieSecret' | 'trustedProxies' | 'railwayPublicOrigin' | 'staticDir'>;
  logStream?: { write(line: string): void };
}

/** The composition root shared by the CLI and the golden harness. */
export function createApplication(options: ApplicationOptions) {
  const clock = options.clock ?? realClock;
  const defaults = limitsConfigSchema.parse(readConfig('limits.json'));
  const limits = options.limits ? options.limits(defaults) : defaults;
  const loadedRoster = rosterConfigSchema.parse(readConfig('roster.json'));
  const loadedSources = sourcesConfigSchema.parse(readConfig('sources.json'));
  const live = options.live;
  const roster = live
    ? rosterConfigSchema.parse({ ...loadedRoster, identities: { ...loadedRoster.identities, live: live.identities } })
    : loadedRoster;
  const sourceConfig = live ? sourcesConfigSchema.parse({ ...loadedSources, live: live.source }) : loadedSources;
  const source = sourceConfig.fixture;
  const defaultRules = rulesConfigSchema.parse(readConfig('rules.json'));
  const rules = options.rules ? options.rules(defaultRules) : defaultRules;
  const cacheForMode = () => createRawCache({ clock, ttlMinutes: limits.evidence.ttlMinutes });
  const urlsForMode = (sources: SourceBlock) => createUrlBuilders({
    slackWorkspaceDomain: sources.slack.workspaceDomain,
    githubOwner: sources.github.owner,
    githubRepo: sources.github.repo,
  });
  const fixtureDisplay = { cache: cacheForMode(), urls: urlsForMode(source) };
  const liveDisplay = live && { cache: cacheForMode(), urls: urlsForMode(live.source) };
  const liveBaseline = live && baselineSchema.parse(live.baseline);
  if (liveBaseline && liveBaseline.mode !== 'live') throw new Error('The live baseline must be declared as live.');
  const initialMode = options.initialMode ?? 'fixture';
  if (initialMode === 'live' && !live) throw new Error('Live mode requires configured provider services.');
  let activeMode = initialMode;
  const display = () => activeMode === 'live' ? liveDisplay! : fixtureDisplay;
  const llmFixtures = indexLlmFixtures(loadLlmFixtures());
  const baseline = readJson(join(fixtures, 'baselines/fixture.json'));
  const scenario = loadFixtureScenario(join(fixtures, 'scenario'));
  let onReset = () => {};
  const store = openStore(options.databaseFile, {
    limits, roster, sources: sourceConfig,
    availableModes: live ? ['fixture', 'live'] : ['fixture'],
    loadBaseline: (mode) => mode === 'fixture' ? baseline : liveBaseline,
    onReset: () => onReset(),
    display: {
      pr: (number) => display().cache.pulls.get(pullKey(number))?.pull ?? null,
      threadAuthors: (channelId, rootTs) => {
        const messages = display().cache.threads.get(threadKey(channelId, rootTs));
        return messages ? Object.fromEntries(messages.map((message) => [message.ts, message.user])) : null;
      },
      slackThreadUrl: (channelId, ts) => display().urls.slackPermalink(channelId, ts),
      prUrl: (number) => display().urls.pullRequest(number),
    },
  });
  try {
    const queries = createQueries(store, clock);
    const admin = createAdminCommands(store, clock);
    const human = createHumanCommands(store, clock);
    if (queries.getSettings().epoch === 0) {
      const seeded = admin.reset({ mode: initialMode, variant: options.variant ?? 'none', studyPersonaId: options.studyPersonaId ?? null });
      if (!seeded.ok) throw new Error(`Baseline setup failed (${seeded.code}): ${seeded.message}`);
    }
    activeMode = queries.getSettings().mode;
    if (activeMode === 'live' && !live) throw new Error('This database uses live mode. Configure the live services before starting it.');
    const resetAt = (): string => (
      store.db.prepare("SELECT value FROM app_setting WHERE key = 'reset_at'").pluck().get() as string | undefined
    ) ?? clock.now();
    const latencyMs = options.latency === false ? { github: 0, slack: 0, llm: 0 } : limits.fixture.latencyMs;
    const fixture = createFixtureSources({ scenario, sources: source, clock, resetAt: resetAt(), historyPageSize: limits.slack.historyPageSize, concurrency: limits.concurrency, latencyMs: { ...latencyMs, llm: 0 } });
    const fixtureProvider = createFixtureProvider({
      fixtures: llmFixtures, variant: () => queries.getSettings().variant, latencyMs: latencyMs.llm,
      onCall: ({ task, signal }) => {
        signal.throwIfAborted();
        return fixture.gate.run({ port: 'llm', method: task }, () => undefined, (fault) => {
          const kind = fault.port === 'llm' ? fault.kind : 'transient';
          return new LlmProviderError(kind, kind === 'timeout' || kind === 'invalid_output', 'Fixture provider fault');
        });
      },
    });
    const llmOptions = {
      spend: createSpendCommands(store, clock), rules,
      ...(options.llmLog ? { log: options.llmLog } : {}),
      ...(options.prompts ? { prompts: options.prompts(createPrompts(rules.llmOutput)) } : {}),
    };
    const llm = createLlmGateway({
      ...llmOptions, limits, model: limits.llm.model.fixture,
      provider: options.provider ? options.provider(fixtureProvider) : fixtureProvider,
    });
    const pipelineOptions = { clock, queries, limits, roster, rules, commands: createPipelineCommands(store, clock) };
    const fixturePipeline = createPipeline({
      ...pipelineOptions, ...fixtureDisplay, llm, sources: source, github: fixture.github, slack: fixture.slack, mode: 'fixture',
    });
    const livePrompts = live && createLivePrompts(rules.llmOutput);
    const liveLlm = live && livePrompts && createLlmGateway({
      ...llmOptions, provider: live.provider, model: live.model,
      prompts: options.prompts?.(livePrompts) ?? livePrompts,
      limits: { ...limits, llm: {
        ...limits.llm, pricePerMillionTokens: live.prices,
        maxOutputTokens: limits.llm.liveMaxOutputTokens ?? limits.llm.maxOutputTokens,
      } },
    });
    const livePipeline = live && liveDisplay && liveLlm && createPipeline({
      ...pipelineOptions, ...liveDisplay, llm: liveLlm, sources: live.source, github: live.github, slack: live.slack, mode: 'live',
    });
    const pipeline = () => activeMode === 'live' ? livePipeline! : fixturePipeline;
    onReset = () => {
      fixturePipeline.reset();
      livePipeline?.reset();
      fixtureDisplay.cache.clear();
      liveDisplay?.cache.clear();
      llm.clearCache();
      liveLlm?.clearCache();
      fixture.reset(resetAt());
      activeMode = queries.getSettings().mode;
    };
    const app = createApp({
      clock, queries, admin, human, get pipeline() { return pipeline(); }, config: { ...options.http, roster, limits },
      dbHealthy: () => store.db.prepare('SELECT 1').pluck().get() === 1,
      ...(options.logStream ? { logStream: options.logStream } : {}),
    });
    app.addHook('onClose', async () => {
      await Promise.all([fixturePipeline.close(), livePipeline?.close()]);
      store.db.close();
    });
    return { app, admin, human, queries, get pipeline() { return pipeline(); }, fixture };
  } catch (error) {
    store.db.close();
    throw error;
  }
}

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Set ${name} before starting the server.`);
  return value;
}

export function loadLiveServices(): LiveServices {
  const { live: source } = sourcesConfigSchema.parse(readConfig('sources.json'));
  const { live: identities } = rosterConfigSchema.parse(readConfig('roster.json')).identities;
  const limits = limitsConfigSchema.parse(readConfig('limits.json'));
  const { model, livePricePerMillionTokens: prices, liveReasoningEffort: reasoningEffort } = limits.llm;
  const baselinePath = join(fixtures, 'baselines', 'live.json');
  if (!source || !identities || !model.live || !prices || !existsSync(baselinePath)) {
    throw new Error('Live mode requires live sources, roster, model, pricing, and a live baseline.');
  }
  return {
    source, identities, baseline: readJson(baselinePath), model: model.live, prices,
    github: createLiveGitHubPort({
      ...source.github, pageSize: limits.github.pageSize, concurrency: limits.concurrency.github, token: required('GITHUB_TOKEN'),
    }),
    slack: createLiveSlackPort({
      whitelist: createWhitelist(source), pageSize: limits.slack.historyPageSize, concurrency: limits.concurrency.slack, token: required('SLACK_BOT_TOKEN'),
    }),
    provider: createOpenAiProvider({
      apiKey: required('OPENAI_API_KEY'),
      ...(reasoningEffort ? { reasoningEffort } : {}),
    }),
  };
}

async function main() {
  const production = process.env.NODE_ENV === 'production';
  const dataDir = process.env.DATA_DIR ?? (production ? '/data' : root);
  if (production) assertVolumeMarker(dataDir);
  const mode = process.env.MODE || 'fixture';
  if (mode !== 'fixture' && mode !== 'live') throw new Error('Use MODE=fixture or MODE=live.');
  const accessCode = required('ACCESS_CODE');
  const adminCode = required('ADMIN_CODE');
  const cookieSecret = required('SESSION_SECRET');
  if (production && (Buffer.byteLength(cookieSecret, 'utf8') < 32 || new Set([accessCode, adminCode, cookieSecret]).size !== 3)) {
    throw new Error('Production requires distinct access, facilitator and signing secrets, with a signing secret of at least 32 bytes.');
  }
  const ingressMode = process.env.INGRESS_MODE;
  const publicOrigin = process.env.PUBLIC_ORIGIN;
  if (ingressMode !== undefined && ingressMode !== 'railway-edge') throw new Error('Use INGRESS_MODE=railway-edge for Railway, or unset INGRESS_MODE.');
  if (ingressMode === 'railway-edge' && !publicOrigin) throw new Error('Set PUBLIC_ORIGIN when using Railway ingress.');
  if (ingressMode === undefined && publicOrigin !== undefined) throw new Error('Set INGRESS_MODE=railway-edge to use PUBLIC_ORIGIN.');
  const proxySetting = process.env.TRUSTED_PROXIES;
  if (ingressMode === 'railway-edge' && proxySetting !== undefined) throw new Error('Unset TRUSTED_PROXIES when using Railway ingress.');
  const trustedProxies = proxySetting?.split(',').map((item) => item.trim()).filter(Boolean);
  const runtime = createApplication({
    databaseFile: production ? databaseOnVolume(dataDir, process.env.DATABASE_FILE) : process.env.DATABASE_FILE ?? ':memory:',
    initialMode: mode,
    ...(mode === 'live' ? { live: loadLiveServices() } : {}),
    http: {
      accessCode, adminCode, cookieSecret,
      staticDir: join(root, 'dist/client'),
      ...(trustedProxies?.length ? { trustedProxies } : {}),
      ...(publicOrigin !== undefined ? { railwayPublicOrigin: publicOrigin } : {}),
    },
    logStream: process.stdout,
  });
  try {
    await runtime.app.listen({ host: process.env.HOST ?? '0.0.0.0', port: Number(process.env.PORT ?? '8080') });
  } catch (error) {
    await runtime.app.close();
    throw error;
  }
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => void runtime.app.close());
}

if (import.meta.main) {
  void main().catch((error: unknown) => {
    process.stderr.write(`${error instanceof Error ? error.message : 'Server startup failed.'}\n`);
    process.exitCode = 1;
  });
}
