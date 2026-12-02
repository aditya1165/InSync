// Fixture consistency (plan §13.4): the hand-written scenario is internally consistent, uses the frozen
// formats, and every derived field (patches, line counts, blob SHAs, digests) is what the fixture tools
// compute. The runbook-text check is in runbook-text.test.ts.
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { load as loadYaml } from 'js-yaml';
import { limitsConfigSchema, rulesConfigSchema } from '#shared/config.ts';
import { fixtureTs } from '#shared/fixtures/time.ts';
import { messageDigests as wp1MessageDigests } from '../../../server/sources/digests.ts';
import { threadFingerprint as wp1ThreadFingerprint } from '../../../server/sources/fingerprints.ts';
import { PROMPT_VERSIONS } from '../../../server/llm/prompts/index.ts';
import { createGoldenHarness, reportKeys } from '../harness/index.ts';
import { expandPermalinks } from '../../../server/sources/fixture/world.ts';
import {
  applyGithubPatch,
  draftRefsIn,
  FIXTURES_DIR,
  fixturePersona,
  fixturePersonas,
  fixtureSources,
  gitBlobSha,
  loadLlmDrafts,
  loadScenario,
  mainAtReset,
  materializeLlmFixtures,
  messageDigest,
  permalinkTokens,
  prByKey,
  REPO_ROOT,
  staleDerivedFiles,
  syntheticCommitSha,
  threadByKey,
  threadFingerprint,
} from '../../../scripts/fixture-tools.ts';

const s = loadScenario();
const drafts = loadLlmDrafts();
const sources = fixtureSources();
const limits = limitsConfigSchema.parse(JSON.parse(readFileSync(join(REPO_ROOT, 'config/limits.json'), 'utf8')));
const rules = rulesConfigSchema.parse(JSON.parse(readFileSync(join(REPO_ROOT, 'config/rules.json'), 'utf8')));
const WINDOW_MINUTES = limits.window.defaultDays * 24 * 60;
const slackIds = new Set(fixturePersonas().map((p) => p.slackUserId));
const logins = new Set(fixturePersonas().map((p) => p.githubLogin));
const sameRef = (a: { offsetMinutes: number; seq: number }, b: { offsetMinutes: number; seq: number }) => a.offsetMinutes === b.offsetMinutes && a.seq === b.seq;

function filesUnder(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? filesUnder(join(dir, e.name)) : [join(dir, e.name)]));
}

describe('the fixture tree', () => {
  it('holds the scenario files, drafts and replay fixtures', () => {
    const top = readdirSync(FIXTURES_DIR).sort();
    expect(top).toEqual(['README.md', 'baselines', 'llm', 'llm-drafts', 'scenario', 'variants']);
    const slack = readdirSync(join(FIXTURES_DIR, 'scenario/slack')).sort();
    expect(slack).toEqual(['T1.json', 'T2.json', 'T3.json', 'T4a.json', 'T4b.json', 'T5.json', 'channels.json']);
    expect(readdirSync(join(FIXTURES_DIR, 'scenario/github/prs')).sort()).toEqual(['A.json', 'B.json', 'C.json', 'D.json', 'E.json', 'F.json', 'G.json']);
  });

  it('every derived field is current (`node scripts/fixture-tools.ts check`)', () => {
    expect(staleDerivedFiles(s)).toEqual([]);
  });
});

describe('Slack fixtures', () => {
  it('channels.json lists exactly the configured fixture channels; #product-internal exists but is not whitelisted (S-3)', () => {
    expect(s.channels.channels).toEqual(sources.channels.map(({ id, name }) => ({ id, name })));
    expect(sources.channels.find((c) => c.name === 'product-internal')?.whitelisted).toBe(false);
  });

  it('every thread is in a known channel and every author and reactor is a roster fixture ID (A-5)', () => {
    const channelIds = new Set(s.channels.channels.map((c) => c.id));
    for (const t of s.threads) {
      expect(channelIds.has(t.channelId), t.key).toBe(true);
      for (const m of t.messages) {
        expect(slackIds.has(m.user), `${t.key} author ${m.user}`).toBe(true);
        for (const r of m.reactions) for (const u of r.users) expect(slackIds.has(u), `${t.key} reactor ${u}`).toBe(true);
      }
    }
  });

  it('the file name is the thread key, and keys are unique', () => {
    expect(s.threads.map((t) => t.key).sort()).toEqual(['T1', 'T2', 'T3', 'T4a', 'T4b', 'T5']);
  });

  it('every message lies inside the default 14-day window, before reset, with replies after their root', () => {
    for (const t of s.threads) {
      const [root, ...replies] = t.messages;
      for (const m of t.messages) {
        expect(m.id.offsetMinutes, t.key).toBeGreaterThan(-WINDOW_MINUTES);
        expect(m.id.offsetMinutes, t.key).toBeLessThan(0);
        expect(m.editedAtOffsetMinutes, t.key).toBeNull();
      }
      for (const r of replies) expect(r.id.offsetMinutes, t.key).toBeGreaterThan(root!.id.offsetMinutes);
    }
  });

  it('message IDs are unique per channel', () => {
    const seen = new Set<string>();
    for (const t of s.threads) {
      for (const m of t.messages) {
        const id = `${t.channelId}:${m.id.offsetMinutes}:${m.id.seq}`;
        expect(seen.has(id), id).toBe(false);
        seen.add(id);
      }
    }
  });

  it('Alex stays out of the S-1 and S-2 threads ("You weren\'t in this thread", FR-DL-13)', () => {
    const alex = fixturePersona('alex').slackUserId;
    for (const key of ['T1', 'T2']) for (const m of threadByKey(s, key).messages) expect(m.user).not.toBe(alex);
  });
});

describe('GitHub fixtures', () => {
  it('repo.json names the configured repo and default branch', () => {
    expect(s.repo).toMatchObject({ owner: sources.github.owner, name: sources.github.repo, defaultBranch: sources.github.defaultBranch });
  });

  it('repo.json is main at reset: the fork point plus the merged PRs\' heads, with real blob SHAs', () => {
    const tree = mainAtReset(s);
    expect(s.repo.files).toEqual([...tree].map(([path, content]) => ({ path, blobSha: gitBlobSha(content) })).sort((a, b) => (a.path < b.path ? -1 : 1)));
    expect(s.repo.headSha).toBe(syntheticCommitSha('main', s.repo.files));
    for (const pr of s.prs.filter((p) => p.state === 'merged')) {
      for (const f of pr.headFiles) expect(s.repo.files).toContainEqual(f);
    }
  });

  it('every file under files/ is the fork point or a PR head (no orphan files)', () => {
    const used = new Set([...s.mainFiles.keys()].map((p) => `main/${p}`));
    for (const pr of s.prs) for (const f of pr.files) used.add(`pr-${pr.number}/${f.path}`);
    const onDisk = filesUnder(join(FIXTURES_DIR, 'scenario/github/files')).map((f) => relative(join(FIXTURES_DIR, 'scenario/github/files'), f));
    expect(onDisk.sort()).toEqual([...used].sort());
  });

  it('the contract keeps every $ref local (an external $ref means "Impact uncertain", R2-5)', () => {
    const refs: string[] = [];
    const walk = (v: unknown): void => {
      if (Array.isArray(v)) v.forEach(walk);
      else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) {
        if (k === '$ref') refs.push(String(x));
        else walk(x);
      }
    };
    walk(loadYaml(s.mainFiles.get(sources.github.contractPath)!));
    expect(refs.length).toBeGreaterThan(0);
    for (const r of refs) expect(r.startsWith('#/'), r).toBe(true);
  });

  it('issues are assigned to roster logins, and their numbers never collide with PR numbers', () => {
    for (const i of s.issues.issues) for (const a of i.assignees) expect(logins.has(a), a).toBe(true);
    const issueNumbers = new Set(s.issues.issues.map((i) => i.number));
    for (const pr of s.prs) expect(issueNumbers.has(pr.number), `PR ${pr.key}`).toBe(false);
  });

  describe.each(['A', 'B', 'C', 'D', 'E', 'F'])('PR-%s', (key) => {
    const pr = prByKey(s, key);

    it('is authored by a roster login, targets main, and lies inside the window', () => {
      expect(logins.has(pr.author)).toBe(true);
      expect(pr.baseRef).toBe(sources.github.defaultBranch);
      expect(pr.createdOffsetMinutes).toBeGreaterThan(-WINDOW_MINUTES);
      expect(pr.updatedOffsetMinutes).toBeGreaterThanOrEqual(pr.createdOffsetMinutes);
      expect(pr.updatedOffsetMinutes).toBeLessThan(0);
    });

    it('each file\'s patch applies to its fork-point version and yields its head version', () => {
      for (const f of pr.files) {
        expect(f.status).toBe('modified');
        expect(f.patch, f.path).not.toBeNull();
        expect(applyGithubPatch(s.mainFiles.get(f.path)!, f.patch!), f.path).toBe(s.prFiles.get(pr.number)?.get(f.path));
      }
    });

    it('additions and deletions equal the patch\'s + and - lines, and the patch is bare @@ hunks', () => {
      for (const f of pr.files) {
        const lines = f.patch!.split('\n');
        expect(lines[0]).toMatch(/^@@ -\d+(,\d+)? \+\d+(,\d+)? @@$/);
        expect(lines.filter((l) => l.startsWith('+')).length).toBe(f.additions);
        expect(lines.filter((l) => l.startsWith('-')).length).toBe(f.deletions);
      }
    });

    it('headFiles carry the blob SHAs of the head contents, and headSha names that tree', () => {
      expect(pr.headFiles.map((f) => f.path)).toEqual(pr.files.map((f) => f.path));
      for (const f of pr.headFiles) expect(f.blobSha).toBe(gitBlobSha(s.prFiles.get(pr.number)!.get(f.path)!));
      const tree = new Map(s.mainFiles);
      for (const [path, content] of s.prFiles.get(pr.number) ?? []) tree.set(path, content);
      expect(pr.headSha).toBe(syntheticCommitSha(`pr-${pr.number}`, [...tree].map(([path, content]) => ({ path, blobSha: gitBlobSha(content) }))));
    });

    it('every permalink token points at a fixture thread root posted before the PR', () => {
      for (const token of permalinkTokens(`${pr.title}\n${pr.body}`)) {
        const thread = s.threads.find((t) => t.channelId === token.channelId && sameRef(t.messages[0]!.id, token.ref));
        expect(thread, JSON.stringify(token)).toBeDefined();
        expect(thread!.messages[0]!.id.offsetMinutes).toBeLessThan(pr.createdOffsetMinutes);
      }
    });
  });

  it('PR-A links T1 and PR-C links T3; no other PR links a thread or names a DEC-n (S-1, S-3, S-5b)', () => {
    const links = (key: string) => permalinkTokens(prByKey(s, key).body).map((t) => s.threads.find((x) => x.channelId === t.channelId && sameRef(x.messages[0]!.id, t.ref))?.key);
    expect(links('A')).toEqual(['T1']);
    expect(links('C')).toEqual(['T3']);
    for (const key of ['B', 'D', 'E', 'F']) expect(links(key), key).toEqual([]);
    for (const pr of s.prs) expect(`${pr.title} ${pr.body}`, pr.key).not.toMatch(/DEC-\d/);
  });

  it('T1 and PR-A, and T2 and PR-B, are within the ±7-day timing window (signal T)', () => {
    const days = rules.link.timingWindowDays * 24 * 60;
    for (const [t, p] of [['T1', 'A'], ['T2', 'B']] as const) {
      expect(Math.abs(prByKey(s, p).createdOffsetMinutes - threadByKey(s, t).messages[0]!.id.offsetMinutes)).toBeLessThanOrEqual(days);
    }
  });

  it('S-4 noise PRs never name a mapped endpoint or component', () => {
    for (const key of ['D', 'E', 'F']) {
      const pr = prByKey(s, key);
      const text = [pr.title, pr.body, ...pr.files.map((f) => f.patch ?? '')].join('\n');
      for (const c of s.baseline.components) {
        expect(text, key).not.toContain(c.name);
        for (const e of c.endpoints) expect(text, key).not.toContain(e.pathTemplate);
      }
    }
  });
});

describe('baseline (runbook Part E; A-7)', () => {
  const b = s.baseline;

  it('mappings point at files on main and operations in the contract; the verifier is a persona', () => {
    const contract = loadYaml(s.mainFiles.get(sources.github.contractPath)!) as { paths: Record<string, Record<string, unknown>> };
    // UD-30 / C-1: the contract stays as the runbook has it, so GET /orders (served by routes/orders.ts) is the one mapped operation it doesn't list.
    const outsideContract = new Set(['GET /orders']);
    for (const c of b.components) {
      for (const p of c.paths) expect(s.mainFiles.has(p), p).toBe(true);
      for (const e of c.endpoints) {
        if (outsideContract.has(`${e.method} ${e.pathTemplate}`)) continue;
        expect(contract.paths[e.pathTemplate]?.[e.method.toLowerCase()], `${e.method} ${e.pathTemplate}`).toBeDefined();
      }
      if (c.verified) expect(fixturePersonas().some((p) => p.id === c.verified!.by)).toBe(true);
    }
  });

  it('task links name issues assigned to Alex and known components', () => {
    const alex = fixturePersona('alex').githubLogin;
    for (const tc of b.taskComponents) {
      expect(s.issues.issues.find((i) => i.number === tc.taskId)?.assignees).toContain(alex);
      expect(b.components.some((c) => c.id === tc.componentId)).toBe(true);
    }
  });

  it('the T1 thread observation carries the per-message digests and the fingerprint the tools compute (A-7)', () => {
    const obs = b.observations.find((o) => o.key === 'T1');
    expect(obs?.kind).toBe('slack_thread');
    if (obs?.kind !== 'slack_thread') return;
    const t1 = threadByKey(s, 'T1');
    expect(obs.channelId).toBe(t1.channelId);
    expect(obs.root).toEqual(t1.messages[0]!.id);
    expect(obs.messageDigests).toEqual(t1.messages.map((m) => ({ message: m.id, digest: messageDigest(m) })));
    expect(obs.fingerprint).toBe(threadFingerprint(t1));
  });

  it('every decision version cites messages of its own thread with matching digests', () => {
    for (const d of b.decisions) {
      const thread = s.threads.find((t) => t.channelId === d.channelId && sameRef(t.messages[0]!.id, d.root));
      expect(thread, d.id).toBeDefined();
      for (const v of d.versions) {
        expect(b.observations.some((o) => o.key === v.observationKey)).toBe(true);
        for (const e of v.evidence) {
          const m = thread!.messages.find((x) => sameRef(x.id, e.message));
          expect(m, `${d.id} v${v.versionNo}`).toBeDefined();
          expect(e.digest).toBe(messageDigest(m!));
        }
      }
      if (d.human) expect(d.versions.some((v) => v.versionNo === d.human!.versionNo)).toBe(true);
    }
  });

  it('DEC-1 is T1, Confirmed by Priya on version 1 (S-1\'s seeded baseline)', () => {
    const dec = b.decisions.find((d) => d.id === 'DEC-1');
    const t1 = threadByKey(s, 'T1');
    expect(dec).toMatchObject({ channelId: t1.channelId, root: t1.messages[0]!.id, human: { status: 'confirmed', by: 'priya', versionNo: 1, supersededBy: null } });
  });

  it('DEC-1 version 1 is exactly the T1 extract_decisions draft, so the first catch-up finds nothing material (A-7, no flag)', () => {
    const draft = drafts.defaults.extract_decisions.find((x) => x.thread === 'T1')!;
    const [c] = (draft.output as { candidates: Array<{ summary: string; status: string; proposal_msg_id: string; agreement_msg_ids: string[] }> }).candidates;
    const v1 = b.decisions.find((d) => d.id === 'DEC-1')!.versions.find((v) => v.versionNo === 1)!;
    expect(v1.summary).toBe(c!.summary);
    expect(v1.aiStatus).toBe(c!.status);
    const ref = (r: string) => threadByKey(s, 'T1').messages[Number(/#(\d+)>$/.exec(r)![1])]!.id;
    expect(v1.evidence.filter((e) => e.role === 'proposal').map((e) => e.message)).toEqual([ref(c!.proposal_msg_id)]);
    expect(v1.evidence.filter((e) => e.role === 'agreement').map((e) => e.message)).toEqual(c!.agreement_msg_ids.map(ref));
  });

  it('every baseline time is before reset and inside the window', () => {
    const offsets = [
      ...b.components.flatMap((c) => (c.verified ? [c.verified.atOffsetMinutes] : [])),
      ...b.observations.map((o) => o.observedAtOffsetMinutes),
      ...b.decisions.flatMap((d) => [...d.versions.map((v) => v.createdAtOffsetMinutes), ...(d.human ? [d.human.atOffsetMinutes] : [])]),
    ];
    for (const o of offsets) {
      expect(o).toBeLessThan(0);
      expect(o).toBeGreaterThan(-WINDOW_MINUTES);
    }
  });

  it('DEC-1 version 1\'s promptVersion is WP3\'s extract_decisions prompt version, so the first catch-up raises no flag (A-7)', () => {
    for (const d of b.decisions) for (const v of d.versions) expect(v.promptVersion).toBe(PROMPT_VERSIONS.extract_decisions);
  });
});

describe('LLM output drafts (fixtures/llm-drafts; plan §13.1 "LLM outputs")', () => {
  const sets = [drafts.defaults, ...drafts.variants.values()];
  const threadKeys = new Set(s.threads.map((t) => t.key));
  const prKeys = new Set(s.prs.map((p) => p.key));
  const W5 = /\b(merged?|merging|open|opened|draft|closed?|breaking|non-breaking|potentially)\b/i;
  const sentences = (text: string) => text.split(/[.!?](?:\s+|$)/).filter((x) => x.trim().length > 0).length;

  it('every draft names a fixture thread, PR or component', () => {
    for (const set of sets) {
      for (const d of set.extract_decisions) expect(threadKeys.has(d.thread), d.thread).toBe(true);
      for (const d of set.explain_impact) {
        expect(prKeys.has(d.pr), d.pr).toBe(true);
        expect(s.baseline.components.some((c) => c.id === d.component), d.component).toBe(true);
      }
      for (const d of set.judge_link) {
        expect(threadKeys.has(d.thread), d.thread).toBe(true);
        expect(prKeys.has(d.pr), d.pr).toBe(true);
      }
    }
  });

  it('every message reference names a real message of its thread', () => {
    for (const set of sets) {
      for (const ref of draftRefsIn(set)) {
        const m = /^<msg:([A-Za-z0-9_-]+)#(\d+)>$/.exec(ref);
        if (!m) continue;
        expect(threadByKey(s, m[1]!).messages[Number(m[2])], ref).toBeDefined();
      }
    }
  });

  it('extract_decisions: at most one candidate; mentioned identifiers appear verbatim; summaries fit the limit', () => {
    for (const set of sets) {
      for (const d of set.extract_decisions) {
        const { candidates } = d.output as { candidates: Array<{ summary: string; mentioned_identifiers: string[] }> };
        expect(candidates.length).toBeLessThanOrEqual(1);
        const text = threadByKey(s, d.thread).messages.map((m) => m.text).join('\n');
        for (const c of candidates) {
          expect(c.summary.length, c.summary).toBeLessThanOrEqual(rules.llmOutput.extractDecisionsSummaryChars);
          for (const id of c.mentioned_identifiers) expect(text, id).toContain(id);
        }
      }
    }
  });

  it('likely_agreed always cites agreement from an author other than the proposer (so 5a passes validation, OVC1)', () => {
    const msg = (ref: string) => {
      const [, key, i] = /^<msg:([A-Za-z0-9_-]+)#(\d+)>$/.exec(ref)!;
      return threadByKey(s, key!).messages[Number(i)]!;
    };
    for (const set of sets) {
      for (const d of set.extract_decisions) {
        for (const c of (d.output as { candidates: Array<{ status: string; proposal_msg_id: string; agreement_msg_ids: string[] }> }).candidates) {
          if (c.status !== 'likely_agreed') continue;
          expect(c.agreement_msg_ids.length).toBeGreaterThan(0);
          for (const a of c.agreement_msg_ids) expect(msg(a).user).not.toBe(msg(c.proposal_msg_id).user);
        }
      }
    }
  });

  it('explain_impact: at most 3 sentences and 400 characters, and no PR-state or classification words (W5)', () => {
    for (const set of sets) {
      for (const d of set.explain_impact) {
        const { explanation } = d.output as { explanation: string };
        expect(explanation.length, d.pr).toBeLessThanOrEqual(rules.llmOutput.explainImpactChars);
        expect(sentences(explanation), d.pr).toBeLessThanOrEqual(rules.llmOutput.explainImpactSentences);
        expect(explanation, d.pr).not.toMatch(W5);
      }
    }
  });

  it('judge_link: rationales fit the limit, and each (thread, PR) pair appears once per set', () => {
    for (const set of sets) {
      const pairs = set.judge_link.map((p) => `${p.thread}×${p.pr}`);
      expect(new Set(pairs).size).toBe(pairs.length);
      for (const p of set.judge_link) expect(p.rationale.length, p.rationale).toBeLessThanOrEqual(rules.llmOutput.judgeLinkRationaleChars);
    }
  });

  it('the base outcomes match plan §13.1: T1 likely_agreed, T2 unresolved, T4 nothing; S-1 implements, S-2 related, others unrelated', () => {
    const status = (key: string) => (drafts.defaults.extract_decisions.find((d) => d.thread === key)?.output as { candidates: Array<{ status: string }> } | undefined)?.candidates.map((c) => c.status);
    expect(status('T1')).toEqual(['likely_agreed']);
    expect(status('T2')).toEqual(['unresolved']);
    expect(status('T5')).toEqual(['likely_agreed']);
    expect(status('T4a')).toEqual([]);
    expect(status('T4b')).toEqual([]);
    expect(drafts.defaults.extract_decisions.find((d) => d.thread === 'T3')).toBeUndefined();
    const agreement = Object.fromEntries(drafts.defaults.judge_link.map((p) => [`${p.thread}×${p.pr}`, p.agreement]));
    expect(agreement).toEqual({
      'T1×A': 'implements',
      'T1×B': 'unrelated',
      'T1×C': 'unrelated',
      'T1×G': 'unrelated',
      'T2×A': 'unrelated',
      'T2×B': 'related',
      'T2×C': 'unrelated',
      'T2×G': 'unrelated',
      'T5×A': 'unrelated',
      'T5×B': 'unrelated',
      'T5×C': 'unrelated',
      'T5×G': 'unrelated',
    });
    expect(drafts.defaults.explain_impact.map((d) => `${d.pr}×${d.component}`).sort()).toEqual(['A×profile-settings', 'B×profile-settings', 'C×notification-preferences', 'G×order-history']);
  });

  it('variant 5a overrides only T2\'s extraction, to likely_agreed citing Sam\'s non-agreeing reply (D11, OVC1)', () => {
    const v = drafts.variants.get('5a')!;
    expect(v.explain_impact).toEqual([]);
    expect(v.judge_link).toEqual([]);
    expect(v.extract_decisions.map((d) => d.thread)).toEqual(['T2']);
    const [c] = (v.extract_decisions[0]!.output as { candidates: Array<{ status: string; agreement_msg_ids: string[] }> }).candidates;
    expect(c).toMatchObject({ status: 'likely_agreed', agreement_msg_ids: ['<msg:T2#1>'] });
    expect(threadByKey(s, 'T2').messages[1]!.user).toBe(fixturePersona('sam').slackUserId);
  });

  it('materializes the checked-in replay fixtures from the real request builders without orphan files', async () => {
    const materialized = materializeLlmFixtures(s, drafts, await reportKeys(createGoldenHarness));
    const expected = [
      ...materialized.fixtures.map((f) => ({ path: `llm/${f.task}/${f.requestKey}.json`, value: f })),
      ...materialized.variants.map((v) => ({ path: `variants/${v.variant}.json`, value: v })),
    ];
    const actual = ['llm', 'variants'].flatMap((dir) => readdirSync(join(FIXTURES_DIR, dir), { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith('.json'))
      .map((entry) => relative(FIXTURES_DIR, join(entry.parentPath, entry.name))));
    expect(actual.sort()).toEqual(expected.map((entry) => entry.path).sort());
    for (const entry of expected) expect(JSON.parse(readFileSync(join(FIXTURES_DIR, entry.path), 'utf8'))).toEqual(entry.value);
  });

  it('replays every base-scenario and variant provider call from the checked-in fixtures', async () => {
    const draftCalls = await reportKeys(createGoldenHarness);
    const replayCalls = await reportKeys((options) => createGoldenHarness({ ...options, llm: 'fixture' }), (harness) => {
      const attempts = harness.llm.outcomes().filter((event) => event.event === 'llm.attempt');
      expect(attempts.map(({ requestKey, outcome }) => [requestKey, outcome])).toEqual(harness.llm.calls().map(({ requestKey }) => [requestKey, 'ok']));
    });
    expect(replayCalls.map((call) => [call.variant, call.requestKey])).toEqual(draftCalls.map((call) => [call.variant, call.requestKey]));
  });
});

describe('alignment with the other lanes', () => {
  it('the baseline digests and fingerprints are WP1\'s functions over the rebased thread', () => {
    const reset = '2026-12-01T00:00:00.000Z';
    for (const o of s.baseline.observations) {
      if (o.kind !== 'slack_thread') continue;
      const t = threadByKey(s, o.key);
      const read = t.messages.map((m) => ({
        ts: fixtureTs(reset, m.id),
        user: m.user,
        text: m.text,
        editedTs: m.editedAtOffsetMinutes === null ? null : fixtureTs(reset, { offsetMinutes: m.editedAtOffsetMinutes, seq: 0 }),
        threadTs: null,
        replyCount: 0,
        latestReply: null,
        reactions: m.reactions,
        subtype: null,
      }));
      expect(o.fingerprint).toBe(wp1ThreadFingerprint(read));
      expect(Object.fromEntries(o.messageDigests.map((d) => [fixtureTs(reset, d.message), d.digest]))).toEqual(wp1MessageDigests(read));
    }
  });

  it('every {{slack-permalink:…}} token in a PR body resolves to a message of the scenario, at any reset time', () => {
    for (const reset of ['2026-12-01T00:00:00.000Z', '2027-03-15T09:30:00.000Z']) {
      const known = new Set(s.threads.flatMap((t) => t.messages.map((m) => `${t.channelId}/${fixtureTs(reset, m.id)}`)));
      for (const pr of s.prs) {
        const expanded = expandPermalinks(pr.body, reset, (channelId, ts) => `${channelId}/${ts}`);
        expect(expanded).not.toContain('{{');
        for (const m of pr.body.matchAll(/\{\{slack-permalink:([A-Z0-9]+):(-?\d+):(\d+)\}\}/g)) {
          expect(known.has(`${m[1]}/${fixtureTs(reset, { offsetMinutes: Number(m[2]), seq: Number(m[3]) })}`)).toBe(true);
        }
      }
    }
  });
});

describe('5b scenario amendment (UD-30, docs/plans/wp7-5b-amendment-draft.md)', () => {
  const alex = () => fixturePersona('alex').githubLogin;

  it('T5.json: Priya\'s root naming GET /orders and Sam\'s "+1, agreed.", inside ±7 days of PR-G', () => {
    const t5 = threadByKey(s, 'T5');
    expect(t5.messages.map((m) => m.user)).toEqual([fixturePersona('priya').slackUserId, fixturePersona('sam').slackUserId]);
    expect(t5.messages[0]!.text).toContain('`GET /orders`');
    expect(t5.messages[1]!.text).toBe('+1, agreed.');
    const g = prByKey(s, 'G');
    expect(Math.abs(g.createdOffsetMinutes - t5.messages[0]!.id.offsetMinutes)).toBeLessThanOrEqual(7 * 24 * 60);
    expect(g.body).not.toMatch(/DEC-\d|slack-permalink/);
  });

  it('issue #4 "Build order history component" is Alex\'s; PR-G is #11, open, and changes only ordersCsv.ts without touching the contract', () => {
    expect(s.issues.issues.find((i) => i.number === 4)).toMatchObject({ title: 'Build order history component', assignees: [alex()], state: 'open' });
    const g = prByKey(s, 'G');
    expect(g).toMatchObject({ number: 11, state: 'open' });
    expect(g.files.map((f) => f.path)).toEqual(['backend/src/export/ordersCsv.ts']);
    expect(g.files[0]!.patch).toContain('formatLocal');
  });

  it('main gains OrderHistory.tsx and useOrders.ts; the baseline maps OrderHistory → GET /orders (orders, useOrders), verified by Priya, linked to #4', () => {
    expect(s.mainFiles.has('frontend/src/components/OrderHistory.tsx')).toBe(true);
    expect(s.mainFiles.has('frontend/src/hooks/useOrders.ts')).toBe(true);
    const c = s.baseline.components.find((x) => x.name === 'OrderHistory')!;
    expect(c.endpoints).toEqual([{ method: 'GET', pathTemplate: '/orders', responseIdentifiers: ['orders', 'useOrders'] }]);
    expect(c.verified?.by).toBe('priya');
    expect(s.baseline.taskComponents).toContainEqual({ taskId: 4, componentId: c.id });
  });

  it('drafts: T5 likely_agreed; PR-G × OrderHistory explanation; T5 × PR-G unrelated by default; variant-5b.json overrides it to implements and nothing else', () => {
    const g = drafts.defaults.judge_link.find((p) => p.thread === 'T5' && p.pr === 'G')!;
    expect(g.agreement).toBe('unrelated');
    const v = drafts.variants.get('5b')!;
    expect(v.extract_decisions).toEqual([]);
    expect(v.explain_impact).toEqual([]);
    expect(v.judge_link.map((p) => `${p.thread}×${p.pr}:${p.agreement}`)).toEqual(['T5×G:implements']);
    expect(drafts.defaults.explain_impact.find((d) => d.pr === 'G')?.output).toMatchObject({ next_actions: ['review_pr'], cited_ids: ['<pr:G>'] });
  });

  it('PR-F\'s title, body and patch never name /orders or OrderHistory, so it stays Excluded for #4 (S-4 unchanged)', () => {
    const f = prByKey(s, 'F');
    const text = [f.title, f.body, ...f.files.map((x) => x.patch ?? '')].join('\n');
    expect(text).not.toMatch(/\/orders|OrderHistory/);
  });
});
