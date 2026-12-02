/**
 * Module dependency rules: design §3 ("Dependency rule"), plan §2 and A-2.
 *
 *   http     → commands, pipeline, queries
 *   pipeline → rules, llm, sources, queries, and commands only through
 *              commands/pipeline-api.ts (beginRun, installObservation, submitSuggestions, finishRun)
 *   llm      → commands only through commands/spend-api.ts (reserveSpend, settleSpend)
 *   commands → store, rules
 *   queries  → store, rules
 *   rules    → nothing internal
 *   sources  → nothing internal
 *   store    → importable only by commands and queries
 *   client   → shared only
 *   shared   → nothing internal; no Node built-ins (it is also bundled into the client)
 *   the module graph is acyclic (R2-4)
 *
 * Every module may import shared/. server/main.ts (the composition root) and test/ are exempt
 * (A-2); nothing may import server/main.ts. scripts/ is outside the module graph.
 */
const SERVER_MODULES = ['http', 'commands', 'queries', 'pipeline', 'rules', 'llm', 'sources', 'store'];
const others = (...allowed) =>
  `^server/(${SERVER_MODULES.filter((m) => !allowed.includes(m)).join('|')})/`;

/** Node built-ins that perform file, network or process I/O (INV-30). */
const IO_BUILTINS = '^(node:)?(fs|fs/promises|net|http|https|http2|dgram|dns|tls|child_process|cluster|worker_threads|readline)$';
const CRON_LIBRARIES = '(^|node_modules/)(node-cron|cron|node-schedule|agenda|bree|croner|toad-scheduler)(/|$)';

module.exports = {
  forbidden: [
    {
      name: 'no-circular',
      comment: 'The module graph must be acyclic (design §3, R2-4).',
      severity: 'error',
      from: {},
      to: { circular: true },
    },
    {
      name: 'nothing-imports-main',
      comment: 'server/main.ts is the composition root; nothing imports it (A-2).',
      severity: 'error',
      from: {},
      to: { path: '^server/main\\.ts$' },
    },
    {
      name: 'http-allowed-modules',
      comment: 'http → commands, pipeline, queries only (design §3, V-12).',
      severity: 'error',
      from: { path: '^server/http/' },
      to: { path: others('http', 'commands', 'pipeline', 'queries') },
    },
    {
      name: 'pipeline-allowed-modules',
      comment: 'pipeline → rules, llm, sources, queries (design §3).',
      severity: 'error',
      from: { path: '^server/pipeline/' },
      to: { path: others('pipeline', 'rules', 'llm', 'sources', 'queries', 'commands') },
    },
    {
      name: 'pipeline-named-commands-only',
      comment: 'pipeline reaches commands only through commands/pipeline-api.ts (design §3, V-13).',
      severity: 'error',
      from: { path: '^server/pipeline/' },
      to: { path: '^server/commands/', pathNot: '^server/commands/pipeline-api\\.ts$' },
    },
    {
      name: 'llm-allowed-modules',
      comment: 'llm → commands (reserveSpend, settleSpend) only (design §3; A-1 keeps validators in llm/).',
      severity: 'error',
      from: { path: '^server/llm/' },
      to: { path: others('llm', 'commands') },
    },
    {
      name: 'llm-named-commands-only',
      comment: 'llm reaches commands only through commands/spend-api.ts (design §3).',
      severity: 'error',
      from: { path: '^server/llm/' },
      to: { path: '^server/commands/', pathNot: '^server/commands/spend-api\\.ts$' },
    },
    {
      name: 'commands-allowed-modules',
      comment: 'commands → store, rules (design §3).',
      severity: 'error',
      from: { path: '^server/commands/' },
      to: { path: others('commands', 'store', 'rules') },
    },
    {
      name: 'queries-allowed-modules',
      comment: 'queries → store, rules (design §3, X-4); never sources, llm or commands.',
      severity: 'error',
      from: { path: '^server/queries/' },
      to: { path: others('queries', 'store', 'rules') },
    },
    {
      name: 'rules-nothing-internal',
      comment: 'rules → nothing internal (design §3).',
      severity: 'error',
      from: { path: '^server/rules/' },
      to: { path: others('rules') },
    },
    {
      name: 'rules-no-io',
      comment: 'rules are pure: no file, network or process I/O (design §3, INV-30).',
      severity: 'error',
      from: { path: '^server/rules/' },
      to: { dependencyTypes: ['core'], path: IO_BUILTINS },
    },
    {
      name: 'sources-nothing-internal',
      comment: 'sources are read-only adapters and import no other server module (design §3).',
      severity: 'error',
      from: { path: '^server/sources/' },
      to: { path: others('sources') },
    },
    {
      name: 'store-only-from-commands-and-queries',
      comment: 'store is importable only by commands and queries (design §3, INV-12).',
      severity: 'error',
      from: { path: '^(server/(http|pipeline|rules|llm|sources)/|client/|shared/)' },
      to: { path: '^server/store/' },
    },
    {
      name: 'store-nothing-internal',
      comment: 'store imports no other server module.',
      severity: 'error',
      from: { path: '^server/store/' },
      to: { path: others('store') },
    },
    {
      name: 'client-shared-only',
      comment: 'client imports only shared/ and its own files (plan §6 step 1).',
      severity: 'error',
      from: { path: '^client/' },
      to: { path: '^(server|scripts|test|fixtures|config)/' },
    },
    {
      name: 'shared-nothing-internal',
      comment: 'shared/ is the contract package; it imports no server, client, script or test code.',
      severity: 'error',
      from: { path: '^shared/' },
      to: { path: '^(server|client|scripts|test)/' },
    },
    {
      name: 'shared-no-node-builtins',
      comment: 'shared/ is bundled into the client, so it uses no Node built-ins.',
      severity: 'error',
      from: { path: '^shared/' },
      to: { dependencyTypes: ['core'] },
    },
    {
      name: 'openai-sdk-only-in-llm',
      comment: 'The OpenAI SDK is importable only by llm (design §3, INV-05).',
      severity: 'error',
      from: { path: '^(?!server/llm/)' },
      to: { path: '(^|node_modules/)openai(/|$)' },
    },
    {
      name: 'source-sdks-only-in-sources',
      comment: 'Slack and GitHub SDKs are importable only by sources (and scripts/, outside the graph).',
      severity: 'error',
      from: { path: '^(?!server/sources/)' },
      to: { path: '(^|node_modules/)(@slack/|@octokit/)' },
    },
    {
      name: 'sqlite-only-in-store',
      comment: 'better-sqlite3 is importable only by store.',
      severity: 'error',
      from: { path: '^(?!server/store/)' },
      to: { path: '(^|node_modules/)better-sqlite3(/|$)' },
    },
    {
      name: 'no-cron-libraries',
      comment: 'Analysis runs only inside user-initiated runs: no scheduler (INV-16).',
      severity: 'error',
      from: {},
      to: { path: CRON_LIBRARIES },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    exclude: { path: '(^|/)(test/arch/samples|node_modules)/' },
    tsPreCompilationDeps: true,
    combinedDependencies: true,
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['import', 'require', 'node', 'default', 'types'],
      extensions: ['.ts', '.tsx', '.js', '.cjs', '.mjs', '.json'],
    },
    reporterOptions: { text: { highlightFocused: true } },
  },
};
