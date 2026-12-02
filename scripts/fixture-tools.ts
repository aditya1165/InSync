// Fixture tools (plan §13.1; design §7 "a helper script computes keys for hand-written fixtures").
// The scenario under fixtures/ is hand-written from docs/runbooks/scenario-runbook.md; this script only
// derives what can't be typed by hand and must not disagree with the files:
//   - Git blob SHAs, GitHub-style patches (bare @@ hunks) and their additions/deletions;
//   - per-message digests and the thread fingerprint for the baseline (A-7);
//   - the LLM fixtures, named by the real requestKey() of each call a "report keys" run records.
// Nothing is ever read from a live source (R2-13), and it has no Slack, GitHub or OpenAI client.
//
//   node scripts/fixture-tools.ts generate              rewrite derived fields from the hand-written files
//   node scripts/fixture-tools.ts check                 exit 1 if any derived field is stale
//   node scripts/fixture-tools.ts materialize <calls>   write fixtures/llm and fixtures/variants from the
//                                                       calls a report-keys run recorded [awaits WP5]
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyPatch, parsePatch, structuredPatch } from 'diff';
import { z } from 'zod';
import { fixtureBaselineSchema, type FixtureBaseline } from '#shared/baseline.ts';
import { canonicalJson } from '#shared/canonical.ts';
import { rosterConfigSchema, sourcesConfigSchema } from '#shared/config.ts';
import { JUDGE_AGREEMENTS, LLM_TASKS, VARIANTS, type LlmTask, type Variant } from '#shared/enums.ts';
import { issuesFixtureSchema, prFixtureSchema, repoFixtureSchema, type PrFixture } from '#shared/fixtures/github.ts';
import { llmFixtureSchema, variantFixtureSchema, type LlmFixture, type VariantFixture } from '#shared/fixtures/llm.ts';
import { slackChannelsFixtureSchema, slackThreadFixtureSchema, type SlackThreadFixture } from '#shared/fixtures/slack.ts';
import { fixtureTs, type FixtureMessageRef } from '#shared/fixtures/time.ts';
import { componentIdSchema, sha256HexSchema } from '#shared/ids.ts';
import {
  explainImpactInputSchema,
  explainImpactOutputSchema,
  extractDecisionsInputSchema,
  extractDecisionsOutputSchema,
  judgeLinkInputSchema,
  LLM_TASK_SCHEMAS,
} from '#shared/llm/schemas.ts';
import { PROMPT_VERSIONS } from '../server/llm/prompts/index.ts';
import { requestKey } from '../server/llm/requestKey.ts';
import { messageDigest as wp1MessageDigest } from '../server/sources/digests.ts';
import { threadFingerprint as wp1ThreadFingerprint } from '../server/sources/fingerprints.ts';
import type { SlackMessage } from '../server/sources/ports.ts';

export const REPO_ROOT = join(import.meta.dirname, '..');
export const FIXTURES_DIR = join(REPO_ROOT, 'fixtures');

const sha256 = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex');
const byPath = <T extends { path: string }>(a: T, b: T) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
const readJson = (path: string): unknown => JSON.parse(readFileSync(path, 'utf8'));
const toJson = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;

// ── Git ──────────────────────────────────────────────────────────────────────────────────────────

/** The Git blob ID of a file's UTF-8 content (what `git hash-object` prints). */
export function gitBlobSha(content: string): string {
  const body = Buffer.from(content, 'utf8');
  return createHash('sha1').update(`blob ${body.length}\0`).update(body).digest('hex');
}

/**
 * A stand-in commit ID. Fixtures model trees, not commit objects, so a "commit" is SHA-1 over a label
 * and the sorted tree; any content change gives a new ID, as a push or merge would.
 */
export function syntheticCommitSha(label: string, tree: ReadonlyArray<{ path: string; blobSha: string }>): string {
  const entries = tree.map(({ path, blobSha }) => ({ path, blobSha })).sort(byPath);
  return createHash('sha1').update(canonicalJson({ format: 'caac-fixture-commit/1', label, tree: entries }), 'utf8').digest('hex');
}

export interface GithubPatch {
  readonly patch: string;
  readonly additions: number;
  readonly deletions: number;
}

/**
 * GitHub's `patch` field for one file: unified hunks with 3 context lines and no file headers, a count
 * of one omitted and an empty side starting at line 0 (as git prints them), plus the +/- line counts
 * GitHub reports as `additions` and `deletions` (the completeness check of design §6 compares them).
 */
export function githubPatch(base: string, head: string): GithubPatch {
  const { hunks } = structuredPatch('a', 'b', base, head, undefined, undefined, { context: 3 });
  const range = (start: number, count: number) => (count === 1 ? `${start}` : `${count === 0 ? start - 1 : start},${count}`);
  const patch = hunks.map((h) => [`@@ -${range(h.oldStart, h.oldLines)} +${range(h.newStart, h.newLines)} @@`, ...h.lines].join('\n')).join('\n');
  const changed = hunks.flatMap((h) => h.lines);
  return {
    patch,
    additions: changed.filter((l) => l.startsWith('+')).length,
    deletions: changed.filter((l) => l.startsWith('-')).length,
  };
}

/** Apply a bare-hunk patch to its base; false if it doesn't apply exactly. */
export function applyGithubPatch(base: string, patch: string): string | false {
  const parsed = parsePatch(patch);
  if (parsed.length !== 1 || !parsed[0]) return false;
  return applyPatch(base, parsed[0]);
}

// ── Slack ────────────────────────────────────────────────────────────────────────────────────────

/**
 * A Slack permalink inside a fixture PR title or body. Fixture message timestamps derive from the reset
 * time (shared/fixtures/time.ts), so a body can't hold a literal URL; the fixture GitHub adapter (WP1)
 * replaces each token with the permalink of the rebased message.
 */
const PERMALINK_TOKEN = /\{\{slack-permalink:([CGD][A-Z0-9]{2,}):(-?\d+):(\d{1,3})\}\}/g;

export function permalinkToken(channelId: string, ref: FixtureMessageRef): string {
  return `{{slack-permalink:${channelId}:${ref.offsetMinutes}:${ref.seq}}}`;
}

export function permalinkTokens(text: string): Array<{ channelId: string; ref: FixtureMessageRef }> {
  return [...text.matchAll(new RegExp(PERMALINK_TOKEN.source, 'g'))].map((m) => ({
    channelId: m[1]!,
    ref: { offsetMinutes: Number(m[2]), seq: Number(m[3]) },
  }));
}

/** A fixture message as WP1's functions read it: the ts derives from a fixed reset time, so only relative times matter. */
const RESET_FOR_DIGESTS = '2026-01-01T00:00:00.000Z';
type FixtureMessage = SlackThreadFixture['messages'][number];
function asSlackMessage(m: FixtureMessage): SlackMessage {
  return {
    ts: fixtureTs(RESET_FOR_DIGESTS, m.id),
    user: m.user,
    text: m.text,
    editedTs: m.editedAtOffsetMinutes === null ? null : fixtureTs(RESET_FOR_DIGESTS, { offsetMinutes: m.editedAtOffsetMinutes, seq: 0 }),
    threadTs: null,
    replyCount: 0,
    latestReply: null,
    reactions: m.reactions,
    subtype: null,
  };
}

/** Per-message digest (OV5-4): WP1's function (author, text and reactions; no timestamp), so it matches a real read. */
export function messageDigest(message: Pick<FixtureMessage, 'user' | 'text' | 'reactions'>): string {
  return wp1MessageDigest(asSlackMessage({ id: { offsetMinutes: 0, seq: 0 }, editedAtOffsetMinutes: null, ...message }));
}

/** Thread fingerprint (design §4 `source_observation`): WP1's function over the thread's messages. */
export function threadFingerprint(thread: Pick<SlackThreadFixture, 'messages'>): string {
  return wp1ThreadFingerprint(thread.messages.map(asSlackMessage));
}

// ── Trees ────────────────────────────────────────────────────────────────────────────────────────

function filesUnder(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true })
    .flatMap((e) => (e.isDirectory() ? filesUnder(join(dir, e.name)) : e.isFile() ? [join(dir, e.name)] : []))
    .sort();
}

/** SHA-256 over every file's relative path and content hash: the canary test's "fixtures/ unchanged". */
export function treeHash(dir: string): string {
  const entries = filesUnder(dir).map((f) => ({ path: relative(dir, f).split(sep).join('/'), sha: sha256(readFileSync(f, 'latin1')) }));
  return sha256(canonicalJson(entries));
}

// ── Config (fixture identity blocks, A-8) ────────────────────────────────────────────────────────

export interface FixturePersona {
  readonly id: string;
  readonly displayName: string;
  readonly role: string;
  readonly slackUserId: string;
  readonly githubLogin: string;
}

function roster() {
  return rosterConfigSchema.parse(readJson(join(REPO_ROOT, 'config/roster.json')));
}

export function fixturePersonas(): FixturePersona[] {
  const r = roster();
  return r.personas.map((p) => ({ ...p, ...r.identities.fixture[p.id]! }));
}

export function fixturePersona(id: string): FixturePersona {
  const p = fixturePersonas().find((x) => x.id === id);
  if (!p) throw new Error(`no persona ${id} in config/roster.json`);
  return p;
}

export function studyPersonaId(): string {
  return roster().studyPersonaId;
}

export function fixtureSources() {
  const block = sourcesConfigSchema.parse(readJson(join(REPO_ROOT, 'config/sources.json'))).fixture;
  return { workspaceDomain: block.slack.workspaceDomain, channels: block.slack.channels, github: block.github };
}

// ── The scenario ─────────────────────────────────────────────────────────────────────────────────

export interface Scenario {
  readonly dir: string;
  readonly channels: z.infer<typeof slackChannelsFixtureSchema>;
  readonly threads: readonly SlackThreadFixture[];
  readonly repo: z.infer<typeof repoFixtureSchema>;
  readonly issues: z.infer<typeof issuesFixtureSchema>;
  readonly prs: readonly PrFixture[];
  readonly baseline: FixtureBaseline;
  /** files/main: the fork point every scenario PR branches from (the runbook's initial commit). */
  readonly mainFiles: ReadonlyMap<string, string>;
  /** files/pr-<n>: each PR's head versions of the files it changes. */
  readonly prFiles: ReadonlyMap<number, ReadonlyMap<string, string>>;
}

function readTree(dir: string): Map<string, string> {
  return new Map(filesUnder(dir).map((f) => [relative(dir, f).split(sep).join('/'), readFileSync(f, 'utf8')]));
}

/** Load and validate every scenario file with its frozen format (shared/fixtures, shared/baseline.ts). */
export function loadScenario(dir = FIXTURES_DIR): Scenario {
  const slackDir = join(dir, 'scenario/slack');
  const githubDir = join(dir, 'scenario/github');
  const json = (name: string) => readdirSync(name).filter((f) => f.endsWith('.json')).sort();
  const threads = json(slackDir)
    .filter((f) => f !== 'channels.json')
    .map((f) => {
      const t = slackThreadFixtureSchema.parse(readJson(join(slackDir, f)));
      if (`${t.key}.json` !== f) throw new Error(`${f}: key ${t.key} doesn't match the file name`);
      return t;
    });
  const prs = json(join(githubDir, 'prs')).map((f) => {
    const pr = prFixtureSchema.parse(readJson(join(githubDir, 'prs', f)));
    if (`${pr.key}.json` !== f) throw new Error(`prs/${f}: key ${pr.key} doesn't match the file name`);
    return pr;
  });
  const filesDir = join(githubDir, 'files');
  const prFiles = new Map(
    readdirSync(filesDir)
      .filter((d) => /^pr-\d+$/.test(d))
      .map((d) => [Number(d.slice(3)), readTree(join(filesDir, d))] as const),
  );
  return {
    dir,
    channels: slackChannelsFixtureSchema.parse(readJson(join(slackDir, 'channels.json'))),
    threads,
    repo: repoFixtureSchema.parse(readJson(join(githubDir, 'repo.json'))),
    issues: issuesFixtureSchema.parse(readJson(join(githubDir, 'issues.json'))),
    prs,
    baseline: fixtureBaselineSchema.parse(readJson(join(dir, 'baselines/fixture.json'))),
    mainFiles: readTree(join(filesDir, 'main')),
    prFiles,
  };
}

export function threadByKey(s: Scenario, key: string): SlackThreadFixture {
  const t = s.threads.find((x) => x.key === key);
  if (!t) throw new Error(`no fixture thread ${key}`);
  return t;
}

export function prByKey(s: Scenario, key: string): PrFixture {
  const pr = s.prs.find((x) => x.key === key);
  if (!pr) throw new Error(`no fixture PR ${key}`);
  return pr;
}

/** The open issues assigned to the persona's fixture GitHub login: its tasks (FR-ID-04). */
export function tasksOf(s: Scenario, personaId: string): number[] {
  const login = fixturePersona(personaId).githubLogin;
  return s.issues.issues.filter((i) => i.state === 'open' && i.assignees.includes(login)).map((i) => i.number);
}

const sameRef = (a: FixtureMessageRef, b: FixtureMessageRef) => a.offsetMinutes === b.offsetMinutes && a.seq === b.seq;

function threadAt(s: Scenario, channelId: string, root: FixtureMessageRef): SlackThreadFixture {
  const t = s.threads.find((x) => x.channelId === channelId && sameRef(x.messages[0]!.id, root));
  if (!t) throw new Error(`no fixture thread with root ${channelId} ${root.offsetMinutes}.${root.seq}`);
  return t;
}

// ── Derived fields ───────────────────────────────────────────────────────────────────────────────

/** main at reset: the fork point plus the head files of every merged PR, in merge (number) order. */
export function mainAtReset(s: Scenario): Map<string, string> {
  const tree = new Map(s.mainFiles);
  for (const pr of [...s.prs].filter((p) => p.state === 'merged').sort((a, b) => a.number - b.number)) {
    for (const [path, content] of s.prFiles.get(pr.number) ?? []) tree.set(path, content);
  }
  return new Map([...tree].sort(([a], [b]) => (a < b ? -1 : 1)));
}

const blobTree = (tree: ReadonlyMap<string, string>) => [...tree].map(([path, content]) => ({ path, blobSha: gitBlobSha(content) })).sort(byPath);

function deriveRepo(s: Scenario) {
  const { github } = fixtureSources();
  const files = blobTree(mainAtReset(s));
  return repoFixtureSchema.parse({ owner: github.owner, name: github.repo, defaultBranch: github.defaultBranch, headSha: syntheticCommitSha('main', files), files });
}

function derivePr(s: Scenario, pr: PrFixture): PrFixture {
  const heads = s.prFiles.get(pr.number);
  if (!heads) throw new Error(`PR-${pr.key}: no files/pr-${pr.number}/`);
  const files = pr.files.map((f) => {
    const base = f.status === 'added' ? '' : s.mainFiles.get(f.previousPath ?? f.path);
    const head = f.status === 'removed' ? '' : heads.get(f.path);
    if (base === undefined || head === undefined) throw new Error(`PR-${pr.key}: ${f.path} is missing its base or head file`);
    return { ...f, ...githubPatch(base, head) };
  });
  const headTree = new Map(s.mainFiles);
  for (const [path, content] of heads) headTree.set(path, content);
  return prFixtureSchema.parse({
    ...pr,
    headSha: syntheticCommitSha(`pr-${pr.number}`, blobTree(headTree)),
    files,
    headFiles: pr.files.filter((f) => f.status !== 'removed').map((f) => ({ path: f.path, blobSha: gitBlobSha(heads.get(f.path)!) })),
  });
}

function deriveBaseline(s: Scenario): FixtureBaseline {
  const b = s.baseline;
  const observations = b.observations.map((o) => {
    if (o.kind !== 'slack_thread') return o;
    const t = threadAt(s, o.channelId, o.root);
    return { ...o, fingerprint: threadFingerprint(t), messageDigests: t.messages.map((m) => ({ message: m.id, digest: messageDigest(m) })) };
  });
  const decisions = b.decisions.map((d) => {
    const t = threadAt(s, d.channelId, d.root);
    return {
      ...d,
      versions: d.versions.map((v) => ({
        ...v,
        promptVersion: PROMPT_VERSIONS.extract_decisions,
        evidence: v.evidence.map((e) => {
          const m = t.messages.find((x) => sameRef(x.id, e.message));
          if (!m) throw new Error(`${d.id} v${v.versionNo}: evidence ${e.message.offsetMinutes}.${e.message.seq} isn't in its thread`);
          return { ...e, digest: messageDigest(m) };
        }),
      })),
    };
  });
  return fixtureBaselineSchema.parse({ ...b, observations, decisions });
}

/** Every file with derived fields, as the tools would write it (paths relative to the fixtures dir). */
export function derivedFiles(s: Scenario): Array<{ path: string; content: string }> {
  return [
    { path: 'scenario/github/repo.json', content: toJson(deriveRepo(s)) },
    ...s.prs.map((pr) => ({ path: `scenario/github/prs/${pr.key}.json`, content: toJson(derivePr(s, pr)) })),
    { path: 'baselines/fixture.json', content: toJson(deriveBaseline(s)) },
  ];
}

export function staleDerivedFiles(s: Scenario): string[] {
  return derivedFiles(s)
    .filter((f) => readFileSync(join(s.dir, f.path), 'utf8') !== f.content)
    .map((f) => f.path);
}

export function writeDerivedFiles(s: Scenario): string[] {
  const stale = staleDerivedFiles(s);
  for (const f of derivedFiles(s)) if (stale.includes(f.path)) writeFileSync(join(s.dir, f.path), f.content);
  return stale;
}

// ── LLM output drafts (fixtures/llm-drafts) ──────────────────────────────────────────────────────
// Hand-written outputs whose IDs are symbolic, because the real IDs come from WP3's input builders:
//   <msg:T1#0>        message 0 (the root) of fixture thread T1, matched by its text
//   <change:user_name> the changed element whose old or new name is user_name
//   <citation:user_name> / <uncertain:user_name>  the citation or uncertain read whose excerpt has it
// judge_link is a pair table (thread × PR), so the drafts don't depend on how WP5 groups decisions
// into calls. A missing draft or an unresolvable reference is an error, never a guess.

const threadKeySchema = z.string().regex(/^[A-Za-z0-9_-]+$/);
const prKeySchema = z.string().regex(/^[A-Z]$/);
const note = z.string().min(1);

export const llmDraftSetSchema = z.strictObject({
  variant: z.enum(VARIANTS),
  extract_decisions: z.array(z.strictObject({ thread: threadKeySchema, note, output: extractDecisionsOutputSchema })),
  explain_impact: z.array(z.strictObject({ pr: prKeySchema, component: componentIdSchema, note, output: explainImpactOutputSchema })),
  judge_link: z.array(
    z.strictObject({
      thread: threadKeySchema,
      pr: prKeySchema,
      note,
      agreement: z.enum(JUDGE_AGREEMENTS),
      rationale: z.string().min(1),
      evidence_ids: z.array(z.string()),
    }),
  ),
});
export type LlmDraftSet = z.infer<typeof llmDraftSetSchema>;

export interface LlmDrafts {
  readonly defaults: LlmDraftSet;
  readonly variants: ReadonlyMap<Variant, LlmDraftSet>;
}

/** fixtures/llm-drafts/default.json (variant none) and variant-<v>.json. */
export function loadLlmDrafts(dir = FIXTURES_DIR): LlmDrafts {
  const draftsDir = join(dir, 'llm-drafts');
  const sets = readdirSync(draftsDir)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((f) => {
      const set = llmDraftSetSchema.parse(readJson(join(draftsDir, f)));
      const expected = set.variant === 'none' ? 'default.json' : `variant-${set.variant}.json`;
      if (f !== expected) throw new Error(`llm-drafts/${f}: a ${set.variant} draft set belongs in ${expected}`);
      return set;
    });
  const defaults = sets.find((x) => x.variant === 'none');
  if (!defaults) throw new Error('llm-drafts/default.json is missing');
  return { defaults, variants: new Map(sets.filter((x) => x.variant !== 'none').map((x) => [x.variant, x])) };
}

const REF = /^<(msg|change|citation|uncertain|pr):([^>]+)>$/;

/** Every symbolic reference a draft set uses. */
export function draftRefsIn(set: LlmDraftSet): string[] {
  const refs: string[] = [];
  for (const d of set.extract_decisions) for (const c of d.output.candidates) refs.push(c.proposal_msg_id, ...c.agreement_msg_ids, ...c.change_msg_ids);
  for (const d of set.explain_impact) refs.push(...d.output.cited_ids);
  for (const p of set.judge_link) refs.push(...p.evidence_ids);
  return refs;
}

export class DraftResolutionError extends Error {
  readonly kind: 'missing_draft' | 'unresolved_ref' | 'ambiguous';
  constructor(kind: 'missing_draft' | 'unresolved_ref' | 'ambiguous', message: string) {
    super(message);
    this.name = 'DraftResolutionError';
    this.kind = kind;
  }
}

function unique<T>(items: readonly T[], what: string): T {
  if (items.length === 0) throw new DraftResolutionError('unresolved_ref', `${what}: nothing in the input matches`);
  if (items.length > 1) throw new DraftResolutionError('ambiguous', `${what}: ${items.length} input items match`);
  return items[0]!;
}

/** An excerpt matches a message when its text, without leading or trailing ellipses, is part of it. */
function excerptOf(excerpt: string, text: string): boolean {
  const core = excerpt.replace(/^\s*(…|\.\.\.)\s*/, '').replace(/\s*(…|\.\.\.)\s*$/, '');
  return core.length > 0 && text.includes(core);
}

function messageRef(s: Scenario, ref: string): { thread: SlackThreadFixture; text: string } {
  const m = /^<msg:([A-Za-z0-9_-]+)#(\d+)>$/.exec(ref);
  if (!m) throw new DraftResolutionError('unresolved_ref', `${ref} is not a message reference`);
  const thread = threadByKey(s, m[1]!);
  const message = thread.messages[Number(m[2])];
  if (!message) throw new DraftResolutionError('unresolved_ref', `${ref}: ${thread.key} has no message ${m[2]}`);
  return { thread, text: message.text };
}

export interface ResolvedDraft {
  /** The default output for this call. */
  readonly output: unknown;
  /** The variant's output when the variant overrides this call, else null. */
  readonly variantOutput: unknown;
  readonly note: string;
  readonly variantNote: string | null;
}

function resolveExtract(s: Scenario, drafts: LlmDrafts, raw: unknown, variant: Variant): ResolvedDraft {
  const input = extractDecisionsInputSchema.parse(raw);
  const texts = input.thread.messages.map((m) => m.text).sort();
  const thread = s.threads.find((t) => t.messages.length === texts.length && t.messages.map((m) => m.text).sort().every((x, i) => x === texts[i]));
  if (!thread) throw new DraftResolutionError('missing_draft', 'extract_decisions: no fixture thread has exactly these messages');
  const msg = (ref: string) => {
    const { thread: t, text } = messageRef(s, ref);
    if (t.key !== thread.key) throw new DraftResolutionError('unresolved_ref', `${ref} is not in ${thread.key}`);
    return unique(input.thread.messages.filter((m) => m.text === text), ref).id;
  };
  const build = (set: LlmDraftSet | undefined) => {
    const d = set?.extract_decisions.find((x) => x.thread === thread.key);
    if (!d) return null;
    const candidates = d.output.candidates.map((c) => ({
      ...c,
      proposal_msg_id: msg(c.proposal_msg_id),
      agreement_msg_ids: c.agreement_msg_ids.map(msg),
      change_msg_ids: c.change_msg_ids.map(msg),
    }));
    return { output: { candidates }, note: d.note };
  };
  return combine('extract_decisions', thread.key, build(drafts.defaults), variant === 'none' ? null : build(drafts.variants.get(variant)));
}

function resolveExplain(s: Scenario, drafts: LlmDrafts, raw: unknown, variant: Variant): ResolvedDraft {
  const input = explainImpactInputSchema.parse(raw);
  const pr = s.prs.find((p) => p.number === input.pr.number);
  const component = s.baseline.components.find((c) => c.name === input.component.name);
  const slot = `${pr?.key ?? `#${input.pr.number}`} × ${component?.id ?? input.component.name}`;
  const cited = (ref: string) => {
    const m = REF.exec(ref);
    if (!m) throw new DraftResolutionError('unresolved_ref', `${slot}: ${ref} is not a reference`);
    const [, kind, name] = m as unknown as [string, string, string];
    if (kind === 'pr' && name === pr?.key) return input.pr.id;
    if (kind === 'change') return unique(input.changed_elements.filter((e) => e.old === name || e.new === name), ref).id;
    if (kind === 'citation') return unique(input.citations.filter((c) => c.excerpt.includes(name)), ref).id;
    if (kind === 'uncertain') return unique(input.uncertain_reads.filter((r) => r.excerpt.includes(name)), ref).id;
    throw new DraftResolutionError('unresolved_ref', `${slot}: ${ref} can't be cited by explain_impact`);
  };
  const build = (set: LlmDraftSet | undefined) => {
    const d = pr && component ? set?.explain_impact.find((x) => x.pr === pr.key && x.component === component.id) : undefined;
    if (!d) return null;
    return { output: { ...d.output, cited_ids: [...new Set(d.output.cited_ids.map(cited))] }, note: d.note };
  };
  return combine('explain_impact', slot, build(drafts.defaults), variant === 'none' ? null : build(drafts.variants.get(variant)));
}

function resolveJudge(s: Scenario, drafts: LlmDrafts, raw: unknown, variant: Variant): ResolvedDraft {
  const input = judgeLinkInputSchema.parse(raw);
  const pr = s.prs.find((p) => p.number === input.pr.number);
  if (!pr) throw new DraftResolutionError('missing_draft', `judge_link: PR #${input.pr.number} isn't a fixture PR`);
  const allExtract = [drafts.defaults, ...drafts.variants.values()].flatMap((set) => set.extract_decisions);
  const decisions = input.decisions.map((d) => {
    const thread =
      d.messages.length > 0
        ? unique(
            s.threads.filter((t) => d.messages.every((m) => t.messages.some((tm) => excerptOf(m.excerpt, tm.text)))),
            `judge_link decision ${d.decision_id}`,
          )
        : threadByKey(s, unique(allExtract.filter((x) => x.output.candidates.some((c) => c.summary === d.summary)), `judge_link decision ${d.decision_id}`).thread);
    return { d, thread };
  });
  const evidence = (ref: string, { d, thread }: (typeof decisions)[number]) => {
    if (ref.startsWith('<msg:')) {
      const { thread: t, text } = messageRef(s, ref);
      if (t.key !== thread.key) throw new DraftResolutionError('unresolved_ref', `${ref} is not in ${thread.key}`);
      return unique(d.messages.filter((m) => excerptOf(m.excerpt, text)), ref).id;
    }
    const m = /^<change:([^>]+)>$/.exec(ref);
    if (m) return unique(input.pr.changed_elements.filter((e) => e.old === m[1] || e.new === m[1]), ref).id;
    throw new DraftResolutionError('unresolved_ref', `${ref} can't be judge_link evidence`);
  };
  const judgment = (set: LlmDraftSet | undefined, entry: (typeof decisions)[number]) => {
    const p = set?.judge_link.find((x) => x.thread === entry.thread.key && x.pr === pr.key);
    if (!p) return null;
    return {
      judgment: { decision_id: entry.d.decision_id, agreement: p.agreement, rationale: p.rationale, evidence_ids: [...new Set(p.evidence_ids.map((r) => evidence(r, entry)))] },
      note: `${entry.thread.key} × PR-${pr.key}: ${p.note}`,
    };
  };
  const defaults = decisions.map((entry) => {
    const j = judgment(drafts.defaults, entry);
    if (!j) throw new DraftResolutionError('missing_draft', `judge_link: no draft for the pair ${entry.thread.key} × PR-${pr.key}`);
    return j;
  });
  const variantSet = variant === 'none' ? undefined : drafts.variants.get(variant);
  const overrides = decisions.map((entry) => judgment(variantSet, entry));
  const overridden = overrides.some((o) => o !== null);
  return {
    output: { judgments: defaults.map((j) => j.judgment) },
    note: defaults.map((j) => j.note).join(' | '),
    variantOutput: overridden ? { judgments: overrides.map((o, i) => (o ?? defaults[i]!).judgment) } : null,
    variantNote: overridden ? overrides.flatMap((o) => (o ? [o.note] : [])).join(' | ') : null,
  };
}

function combine(task: LlmTask, slot: string, base: { output: unknown; note: string } | null, over: { output: unknown; note: string } | null): ResolvedDraft {
  if (!base) throw new DraftResolutionError('missing_draft', `${task}: no default draft for ${slot}`);
  return { output: base.output, note: `${slot}: ${base.note}`, variantOutput: over?.output ?? null, variantNote: over ? `${slot}: ${over.note}` : null };
}

/** The outputs for one LLM call, with every symbolic reference replaced by the input's own IDs. */
export function resolveDraft(s: Scenario, drafts: LlmDrafts, task: LlmTask, input: unknown, variant: Variant): ResolvedDraft {
  switch (task) {
    case 'extract_decisions':
      return resolveExtract(s, drafts, input, variant);
    case 'explain_impact':
      return resolveExplain(s, drafts, input, variant);
    case 'judge_link':
      return resolveJudge(s, drafts, input, variant);
    case 'extract_changes':
      throw new DraftResolutionError('missing_draft', 'extract_changes (a Should) has no drafts');
  }
}

// ── Materializing the LLM fixtures (report keys) ─────────────────────────────────────────────────

/** One request a report-keys run recorded: exactly what the gateway handed the provider. */
export const recordedLlmCallSchema = z.strictObject({
  task: z.enum(LLM_TASKS),
  requestKey: sha256HexSchema,
  promptVersion: z.string().min(1),
  model: z.string().min(1),
  input: z.unknown(),
  variant: z.enum(VARIANTS),
});
export type RecordedLlmCall = z.infer<typeof recordedLlmCallSchema>;

export interface MaterializedLlmFixtures {
  readonly fixtures: readonly LlmFixture[];
  readonly variants: readonly VariantFixture[];
}

/**
 * Turn recorded calls into fixtures named by requestKey (C11). Each key is recomputed with the real
 * requestKey() first, so a fixture can't carry a key the pipeline would never ask for.
 */
export function materializeLlmFixtures(s: Scenario, drafts: LlmDrafts, calls: readonly RecordedLlmCall[]): MaterializedLlmFixtures {
  const fixtures = new Map<string, LlmFixture>();
  const overrides = new Map<Variant, Map<string, LlmFixture>>();
  const put = (map: Map<string, LlmFixture>, f: LlmFixture) => {
    const existing = map.get(f.requestKey);
    if (existing && canonicalJson(existing.output) !== canonicalJson(f.output)) {
      throw new Error(`requestKey ${f.requestKey} would get two different outputs`);
    }
    map.set(f.requestKey, f);
  };
  for (const call of calls) {
    const key = requestKey({ task: call.task, promptVersion: call.promptVersion, model: call.model, input: call.input });
    if (key !== call.requestKey) throw new Error(`recorded requestKey ${call.requestKey} differs from requestKey() = ${key} (${call.task})`);
    const r = resolveDraft(s, drafts, call.task, call.input, call.variant);
    const fixture = (output: unknown, text: string): LlmFixture =>
      llmFixtureSchema.parse({
        task: call.task,
        requestKey: key,
        promptVersion: call.promptVersion,
        model: call.model,
        note: text,
        output: LLM_TASK_SCHEMAS[call.task].output.parse(output),
      });
    put(fixtures, fixture(r.output, r.note));
    if (r.variantOutput !== null) {
      const map = overrides.get(call.variant) ?? new Map<string, LlmFixture>();
      overrides.set(call.variant, map);
      put(map, fixture(r.variantOutput, `variant ${call.variant}: ${r.variantNote}`));
    }
  }
  const sorted = (m: Map<string, LlmFixture>) => [...m.values()].sort((a, b) => (a.requestKey < b.requestKey ? -1 : 1));
  return {
    fixtures: sorted(fixtures),
    variants: [...overrides].sort(([a], [b]) => (a < b ? -1 : 1)).map(([variant, m]) => variantFixtureSchema.parse({ variant, overrides: sorted(m) })),
  };
}

/** Replace <dir>/llm/<task>/*.json and <dir>/variants/*.json with the materialized set (no orphans). */
export function writeLlmFixtures(dir: string, m: MaterializedLlmFixtures): string[] {
  rmSync(join(dir, 'llm'), { recursive: true, force: true });
  rmSync(join(dir, 'variants'), { recursive: true, force: true });
  const written: string[] = [];
  const write = (path: string, value: unknown) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), toJson(value));
    written.push(path);
  };
  for (const f of m.fixtures) write(`llm/${f.task}/${f.requestKey}.json`, f);
  for (const v of m.variants) write(`variants/${v.variant}.json`, v);
  return written;
}

// ── CLI ──────────────────────────────────────────────────────────────────────────────────────────

function main(argv: readonly string[]): number {
  const [command, arg] = argv;
  if (command === 'generate') {
    const changed = writeDerivedFiles(loadScenario());
    process.stdout.write(changed.length ? `updated:\n  ${changed.join('\n  ')}\n` : 'derived fields are current\n');
    return 0;
  }
  if (command === 'check') {
    const stale = staleDerivedFiles(loadScenario());
    process.stdout.write(stale.length ? `stale (run \`node scripts/fixture-tools.ts generate\`):\n  ${stale.join('\n  ')}\n` : 'derived fields are current\n');
    return stale.length ? 1 : 0;
  }
  if (command === 'materialize' && arg) {
    const calls = z.array(recordedLlmCallSchema).parse(readJson(arg));
    const written = writeLlmFixtures(FIXTURES_DIR, materializeLlmFixtures(loadScenario(), loadLlmDrafts(), calls));
    process.stdout.write(`wrote ${written.length} files\n`);
    return 0;
  }
  process.stderr.write('usage: node scripts/fixture-tools.ts generate | check | materialize <recorded-calls.json>\n');
  return 2;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) process.exitCode = main(process.argv.slice(2));
