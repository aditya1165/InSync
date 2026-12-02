// Schemas for config/*.json (design §3 `config/`; plan §6 step 10; A-8 per-mode identity blocks).
// Config holds no secrets (INV-13, NFR-SEC-01): a secret-shaped string anywhere fails validation.
import { z } from 'zod';
import { githubLoginSchema, personaIdSchema, repoPathSchema, slackChannelIdSchema, slackUserIdSchema } from './ids.ts';

/** Token and key shapes that must never appear in config (PC §4.12 redaction list). */
export const SECRET_PATTERNS: readonly RegExp[] = [
  /\bxox[abposr]-[A-Za-z0-9-]{6,}/, // Slack tokens
  /\bxapp-[A-Za-z0-9-]{6,}/, // Slack app-level tokens
  /\bghp_[A-Za-z0-9]{20,}/, // GitHub classic PAT
  /\bgithub_pat_[A-Za-z0-9_]{20,}/, // GitHub fine-grained PAT
  /\bgh[osu]_[A-Za-z0-9]{20,}/, // other GitHub tokens
  /\bsk-[A-Za-z0-9_-]{16,}/, // OpenAI keys
  /\bAKIA[0-9A-Z]{16}\b/, // AWS access key IDs
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/, // PEM blocks
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/, // JWTs
];

export function findSecretShapedValues(value: unknown, path = '$'): string[] {
  if (typeof value === 'string') return SECRET_PATTERNS.some((re) => re.test(value)) ? [path] : [];
  if (Array.isArray(value)) return value.flatMap((v, i) => findSecretShapedValues(v, `${path}[${i}]`));
  if (value !== null && typeof value === 'object') {
    return Object.entries(value).flatMap(([k, v]) => [
      ...(SECRET_PATTERNS.some((re) => re.test(k)) ? [`${path}.${k} (key)`] : []),
      ...findSecretShapedValues(v, `${path}.${k}`),
    ]);
  }
  return [];
}

/** Wraps a config schema so that a secret-shaped value anywhere is a validation error (INV-13). */
const noSecrets = <T extends z.ZodType>(schema: T) =>
  schema.superRefine((value, ctx) => {
    for (const path of findSecretShapedValues(value)) {
      ctx.addIssue({ code: 'custom', message: `secret-shaped value at ${path}: secrets belong in the environment` });
    }
  });

// ── config/roster.json (FR-ID-03) ─────────────────────────────────────────────────────────────────
const identitySchema = z.strictObject({ slackUserId: slackUserIdSchema, githubLogin: githubLoginSchema });

export const rosterConfigSchema = noSecrets(
  z
    .strictObject({
      personas: z.array(z.strictObject({ id: personaIdSchema, displayName: z.string().min(1), role: z.string().min(1) })).min(1),
      /** The study persona the facilitator locks by default (D10; runbook Part E: Alex). */
      studyPersonaId: personaIdSchema,
      /** One identity block per mode (A-8). `live` is filled in during Increment 2. */
      identities: z.strictObject({
        fixture: z.record(personaIdSchema, identitySchema),
        live: z.record(personaIdSchema, identitySchema).optional(),
      }),
    })
    .superRefine((roster, ctx) => {
      const ids = new Set(roster.personas.map((p) => p.id));
      if (ids.size !== roster.personas.length) ctx.addIssue({ code: 'custom', message: 'duplicate persona id' });
      if (!ids.has(roster.studyPersonaId)) ctx.addIssue({ code: 'custom', message: 'studyPersonaId is not a persona' });
      for (const [mode, block] of Object.entries(roster.identities)) {
        if (block === undefined) continue;
        for (const id of Object.keys(block)) {
          if (!ids.has(id)) ctx.addIssue({ code: 'custom', message: `identities.${mode}.${id} is not a persona` });
        }
        for (const id of ids) {
          if (!(id in block)) ctx.addIssue({ code: 'custom', message: `persona ${id} has no identities.${mode} entry` });
        }
      }
    }),
);
export type RosterConfig = z.infer<typeof rosterConfigSchema>;

// ── config/sources.json (FR-SRC-02/03; the whitelist guards) ─────────────────────────────────────
const sourceBlockSchema = z.strictObject({
  slack: z.strictObject({
    /** `<workspace>.slack.com`, the only Slack host links are built for (INV-14). */
    workspaceDomain: z.string().regex(/^[a-z0-9][a-z0-9-]*\.slack\.com$/),
    channels: z.array(z.strictObject({ id: slackChannelIdSchema, name: z.string().regex(/^[a-z0-9][a-z0-9_-]*$/), whitelisted: z.boolean() })).min(1),
  }),
  github: z.strictObject({
    owner: z.string().min(1),
    repo: z.string().min(1),
    defaultBranch: z.string().min(1),
    /** The configured contract file (design §6). */
    contractPath: repoPathSchema,
  }),
});

export const sourcesConfigSchema = noSecrets(z.strictObject({ fixture: sourceBlockSchema, live: sourceBlockSchema.optional() }));
export type SourcesConfig = z.infer<typeof sourcesConfigSchema>;
export type SourceBlock = z.infer<typeof sourceBlockSchema>;

// ── config/rules.json (PC §4.5 as amended by design §6) ──────────────────────────────────────────
export const rulesConfigSchema = noSecrets(
  z.strictObject({
    /** In the fact key; bump on any rule change (D14, OV-10). */
    rulesVersion: z.string().regex(/^r[0-9]+$/),
    link: z.strictObject({
      /** Signal T: PR activity within ±N days of the thread's activity, either order (HA-18). */
      timingWindowDays: z.number().int().positive(),
    }),
    citations: z.strictObject({
      /** Lines of context on each side of a cited line sent to explain_impact (PC §4.6: ±10). */
      excerptContextLines: z.number().int().nonnegative(),
    }),
    llmOutput: z.strictObject({
      extractDecisionsSummaryChars: z.number().int().positive(),
      explainImpactChars: z.number().int().positive(),
      explainImpactSentences: z.number().int().positive(),
      judgeLinkRationaleChars: z.number().int().positive(),
      judgeLinkMaxDecisions: z.number().int().positive(),
    }),
  }),
);
export type RulesConfig = z.infer<typeof rulesConfigSchema>;

// ── config/limits.json (budgets, caps, TTLs, concurrency; design §5, §9) ─────────────────────────
const positiveInt = z.number().int().positive();

export const limitsConfigSchema = noSecrets(
  z.strictObject({
    window: z.strictObject({
      /** First-run window (FR-CU-08). */
      defaultDays: positiveInt,
      /** Slack lookback before the window for older roots with new replies (UD-17). */
      lookbackDays: positiveInt,
    }),
    slack: z.strictObject({
      historyPageSize: positiveInt,
      /** History pages one run may read before it ends Partial and continues later (R2-6). */
      pageCapPerRun: positiveInt,
      /** Fixed slice width for the in-memory continuation (design §5 stage 2). */
      sliceHours: positiveInt,
      /** Known decision threads re-read per run, least recently attempted first (V9, OV5-11). */
      knownThreadBudget: positiveInt,
    }),
    github: z.strictObject({ pageSize: positiveInt }),
    links: z.strictObject({
      /** The task's already-known relevant PRs used by the prefilter and link re-judging (K-15). */
      knownRelevantPrCap: positiveInt,
      /** (decision version, known PR) pairs judged per run; never-judged first, then oldest judged_at (K3). */
      judgingCapPerRun: positiveInt,
    }),
    evidence: z.strictObject({
      /** Availability older than this is `expired` (C9, OV4-14). */
      ttlMinutes: positiveInt,
    }),
    concurrency: z.strictObject({ llm: positiveInt, github: positiveInt, slack: positiveInt }),
    spend: z.strictObject({
      /** Daily cap on settled + reserved LLM cost (R2-12, NFR-CO-03). */
      dailyCapUsd: z.number().nonnegative(),
    }),
    llm: z.strictObject({
      /** The model per mode; the fixture model name only names the fixture provider. Live is chosen in E-3. */
      model: z.strictObject({ fixture: z.string().min(1), live: z.string().min(1).optional() }),
      liveReasoningEffort: z.enum(['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']).optional(),
      maxInputTokens: positiveInt,
      maxOutputTokens: z.strictObject({ extract_decisions: positiveInt, explain_impact: positiveInt, judge_link: positiveInt, extract_changes: positiveInt }),
      liveMaxOutputTokens: z.strictObject({ extract_decisions: positiveInt, explain_impact: positiveInt, judge_link: positiveInt, extract_changes: positiveInt }).optional(),
      /** USD per million tokens, for worst-case reservations (R2-12). */
      pricePerMillionTokens: z.strictObject({ input: z.number().nonnegative(), output: z.number().nonnegative() }),
      livePricePerMillionTokens: z.strictObject({ input: z.number().positive(), output: z.number().positive() }).optional(),
    }),
    access: z.strictObject({
      /** Access and admin code attempts (PC §4.12); per-IP high enough for a shared campus NAT (design §11). */
      globalAttemptsPerMinute: positiveInt,
      perIpAttemptsPerMinute: positiveInt,
    }),
    runs: z.strictObject({
      /** How long a finished run's snapshot stays in memory for polling. */
      retainFinishedMinutes: positiveInt,
    }),
    fixture: z.strictObject({
      /** Configured latency so fixture mode feels like live mode (A-6; INV-10). 0 in tests. */
      latencyMs: z.strictObject({ llm: z.number().int().nonnegative(), github: z.number().int().nonnegative(), slack: z.number().int().nonnegative() }),
    }),
  }),
);
export type LimitsConfig = z.infer<typeof limitsConfigSchema>;
