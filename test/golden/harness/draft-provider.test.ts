// The LLM-draft machinery behind the golden harness's "report keys" mode (plan §13.1): hand-written
// outputs in fixtures/llm-drafts/ use symbolic references (<msg:T1#0>, <change:user_name>, …) that are
// resolved against the real request inputs, and materialize() names each fixture by the real
// requestKey(). The inputs here are synthetic but follow the frozen input schemas; the real ones come
// from WP3's input builders through WP5's pipeline (the [awaits WP5] todos in consistency.test.ts).
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { llmFixtureSchema, variantFixtureSchema } from '#shared/fixtures/llm.ts';
import type { SlackThreadFixture } from '#shared/fixtures/slack.ts';
import type { LlmInput } from '#shared/llm/schemas.ts';
import { requestKey } from '../../../server/llm/requestKey.ts';
import {
  DraftResolutionError,
  loadLlmDrafts,
  loadScenario,
  materializeLlmFixtures,
  prByKey,
  resolveDraft,
  threadByKey,
  writeLlmFixtures,
  type RecordedLlmCall,
} from '../../../scripts/fixture-tools.ts';
import { DraftLlmProvider } from './draftProvider.ts';

const scenario = loadScenario();
const drafts = loadLlmDrafts();

/** An extract_decisions input for a fixture thread, with whatever ID scheme the input builder picks. */
function extractInput(thread: SlackThreadFixture, idOf = (i: number) => `m${i + 1}`, reverse = false): LlmInput<'extract_decisions'> {
  const authors = new Map<string, string>();
  const pseudonym = (user: string) => authors.get(user) ?? (authors.set(user, `M${authors.size + 1}`), authors.get(user)!);
  const messages = thread.messages.map((m, i) => ({
    id: idOf(i),
    author: pseudonym(m.user),
    text: m.text,
    reply_to: i === 0 ? null : idOf(0),
    reactions: m.reactions.map((r) => ({ name: r.name, authors: r.users.map(pseudonym) })),
  }));
  return { thread: { thread_id: 'thread-1', messages: reverse ? [...messages].reverse() : messages } };
}

function judgeInput(prKey: string, threadKeys: readonly string[]): LlmInput<'judge_link'> {
  const pr = prByKey(scenario, prKey);
  return {
    pr: { id: `pr-${pr.number}`, number: pr.number, title: pr.title, changed_elements: [] },
    decisions: threadKeys.map((key, d) => ({
      decision_id: `DEC-${d + 1}`,
      summary: `summary of ${key}`,
      messages: threadByKey(scenario, key).messages.map((m, i) => ({ id: `d${d + 1}-m${i + 1}`, excerpt: m.text })),
    })),
  };
}

function explainInputA(): LlmInput<'explain_impact'> {
  const pr = prByKey(scenario, 'A');
  return {
    endpoint: { method: 'GET', path: '/users/{id}' },
    component: { name: 'ProfileSettings' },
    pr: { id: `pr-${pr.number}`, number: pr.number, title: pr.title },
    changed_elements: [
      { id: 'ce-1', kind: 'removed_field', old: 'user_name', new: null },
      { id: 'ce-2', kind: 'added_field', old: null, new: 'display_name' },
    ],
    citations: [{ id: 'cit-1', path: 'frontend/src/components/ProfileSettings.tsx', start_line: 10, end_line: 10, excerpt: '<p>{profile.user_name}</p>' }],
    uncertain_reads: [],
  };
}

describe('resolveDraft: extract_decisions', () => {
  it('T1 resolves to likely_agreed, citing the input IDs of Priya\'s root and Sam\'s reply', () => {
    const r = resolveDraft(scenario, drafts, 'extract_decisions', extractInput(threadByKey(scenario, 'T1')), 'none');
    const [c] = (r.output as { candidates: Array<Record<string, unknown>> }).candidates;
    expect(c).toMatchObject({ proposal_msg_id: 'm1', status: 'likely_agreed', agreement_msg_ids: ['m2'] });
    expect(r.variantOutput).toBeNull();
  });

  it('works with any ID scheme and message order the input builder chooses', () => {
    const input = extractInput(threadByKey(scenario, 'T1'), (i) => `id-${100 + i}`, true);
    const [c] = (resolveDraft(scenario, drafts, 'extract_decisions', input, 'none').output as { candidates: Array<Record<string, unknown>> }).candidates;
    expect(c).toMatchObject({ proposal_msg_id: 'id-100', agreement_msg_ids: ['id-101'] });
  });

  it('T2 is unresolved by default; variant 5a overrides it to likely_agreed, citing Sam\'s non-agreeing reply', () => {
    const r = resolveDraft(scenario, drafts, 'extract_decisions', extractInput(threadByKey(scenario, 'T2')), '5a');
    expect((r.output as { candidates: Array<{ status: string }> }).candidates[0]?.status).toBe('unresolved');
    expect((r.variantOutput as { candidates: Array<Record<string, unknown>> }).candidates[0]).toMatchObject({
      status: 'likely_agreed',
      agreement_msg_ids: ['m2'],
    });
  });

  it('5a changes nothing for T1', () => {
    expect(resolveDraft(scenario, drafts, 'extract_decisions', extractInput(threadByKey(scenario, 'T1')), '5a').variantOutput).toBeNull();
  });

  it('the T4 noise threads give no candidate', () => {
    for (const key of ['T4a', 'T4b']) {
      expect(resolveDraft(scenario, drafts, 'extract_decisions', extractInput(threadByKey(scenario, key)), 'none').output).toEqual({ candidates: [] });
    }
  });

  it('a thread that differs from every fixture thread is a missing draft (tests script their own outputs)', () => {
    const t1 = threadByKey(scenario, 'T1');
    const edited = { ...t1, messages: [{ ...t1.messages[0]!, text: 'something else' }, ...t1.messages.slice(1)] };
    expect(() => resolveDraft(scenario, drafts, 'extract_decisions', extractInput(edited), 'none')).toThrow(DraftResolutionError);
  });
});

describe('resolveDraft: explain_impact', () => {
  it('PR-A × ProfileSettings cites the changed elements and the citation by their input IDs', () => {
    const out = resolveDraft(scenario, drafts, 'explain_impact', explainInputA(), 'none').output as { cited_ids: string[]; explanation: string };
    expect([...out.cited_ids].sort()).toEqual(['ce-1', 'ce-2', 'cit-1']);
    expect(out.explanation).toContain('display_name');
  });

  it('a pair with no draft is a missing draft', () => {
    const input = { ...explainInputA(), component: { name: 'NotificationPreferences' } };
    expect(() => resolveDraft(scenario, drafts, 'explain_impact', input, 'none')).toThrow(DraftResolutionError);
  });

  it('a reference that matches nothing in the input is refused', () => {
    const input = { ...explainInputA(), citations: [] };
    try {
      resolveDraft(scenario, drafts, 'explain_impact', input, 'none');
      expect.unreachable();
    } catch (error) {
      expect((error as DraftResolutionError).kind).toBe('unresolved_ref');
    }
  });
});

describe('resolveDraft: judge_link', () => {
  it('assembles one judgment per input decision, in input order, from the pair table', () => {
    const out = resolveDraft(scenario, drafts, 'judge_link', judgeInput('A', ['T2', 'T1']), 'none').output as {
      judgments: Array<{ decision_id: string; agreement: string; evidence_ids: string[] }>;
    };
    expect(out.judgments.map((j) => [j.decision_id, j.agreement])).toEqual([
      ['DEC-1', 'unrelated'],
      ['DEC-2', 'implements'],
    ]);
    expect(out.judgments[1]?.evidence_ids).toContain('d2-m1');
  });

  it('S-2: T2 × PR-B is related', () => {
    const out = resolveDraft(scenario, drafts, 'judge_link', judgeInput('B', ['T2']), 'none').output as { judgments: Array<{ agreement: string }> };
    expect(out.judgments[0]?.agreement).toBe('related');
  });

  it('a pair missing from the table is a missing draft', () => {
    try {
      resolveDraft(scenario, drafts, 'judge_link', judgeInput('D', ['T1']), 'none');
      expect.unreachable();
    } catch (error) {
      expect((error as DraftResolutionError).kind).toBe('missing_draft');
    }
  });
});

describe('materializeLlmFixtures and writeLlmFixtures (report keys)', () => {
  const call = (task: RecordedLlmCall['task'], input: unknown, variant: RecordedLlmCall['variant'] = 'none'): RecordedLlmCall => {
    const parts = { task, promptVersion: 'test-prompt-1', model: 'fixture-model-1', input };
    return { ...parts, requestKey: requestKey(parts), variant };
  };
  let dir: string | null = null;
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
    dir = null;
  });

  it('names each fixture by the recorded requestKey after recomputing it (C11)', () => {
    const c = call('extract_decisions', extractInput(threadByKey(scenario, 'T1')));
    const m = materializeLlmFixtures(scenario, drafts, [c, c]);
    expect(m.fixtures).toHaveLength(1);
    expect(m.fixtures[0]).toMatchObject({ task: 'extract_decisions', requestKey: c.requestKey, promptVersion: 'test-prompt-1', model: 'fixture-model-1' });
  });

  it('refuses a recorded key that requestKey() does not reproduce', () => {
    const c = { ...call('extract_decisions', extractInput(threadByKey(scenario, 'T1'))), requestKey: 'f'.repeat(64) };
    expect(() => materializeLlmFixtures(scenario, drafts, [c])).toThrow(/requestKey/);
  });

  it('puts a variant\'s overridden call in the variant file and every call in the defaults', () => {
    const m = materializeLlmFixtures(scenario, drafts, [
      call('extract_decisions', extractInput(threadByKey(scenario, 'T1')), '5a'),
      call('extract_decisions', extractInput(threadByKey(scenario, 'T2')), '5a'),
    ]);
    expect(m.fixtures).toHaveLength(2);
    expect(m.variants).toHaveLength(1);
    expect(m.variants[0]?.variant).toBe('5a');
    expect(m.variants[0]?.overrides.map((o) => (o.output as { candidates: Array<{ status: string }> }).candidates[0]?.status)).toEqual(['likely_agreed']);
  });

  it('writes fixtures/llm/<task>/<requestKey>.json and fixtures/variants/<v>.json in the frozen formats', () => {
    dir = mkdtempSync(join(tmpdir(), 'caac-llm-'));
    const m = materializeLlmFixtures(scenario, drafts, [
      call('extract_decisions', extractInput(threadByKey(scenario, 'T2')), '5a'),
      call('judge_link', judgeInput('A', ['T1'])),
    ]);
    writeLlmFixtures(dir, m);
    for (const task of ['extract_decisions', 'judge_link']) {
      for (const name of readdirSync(join(dir, 'llm', task))) {
        const parsed = llmFixtureSchema.parse(JSON.parse(readFileSync(join(dir, 'llm', task, name), 'utf8')));
        expect(name).toBe(`${parsed.requestKey}.json`);
      }
    }
    expect(variantFixtureSchema.parse(JSON.parse(readFileSync(join(dir, 'variants', '5a.json'), 'utf8'))).overrides).toHaveLength(1);
  });
});

describe('DraftLlmProvider (the report-keys provider)', () => {
  const request = (input: unknown) => {
    const parts = { task: 'extract_decisions' as const, promptVersion: 'p', model: 'fixture-model-1', input };
    return { ...parts, requestKey: requestKey(parts), system: '', schema: {}, maxOutputTokens: 400, signal: new AbortController().signal };
  };

  it('answers from the drafts and records the call with its variant', async () => {
    const provider = new DraftLlmProvider(scenario, drafts);
    provider.setVariant('5a');
    const response = await provider.complete(request(extractInput(threadByKey(scenario, 'T2'))));
    expect((response.output as { candidates: Array<{ status: string }> }).candidates[0]?.status).toBe('likely_agreed');
    expect(provider.calls().map((c) => [c.task, c.variant])).toEqual([['extract_decisions', '5a']]);
  });

  it('reports a missing draft as a missing fixture that was never dispatched', async () => {
    const provider = new DraftLlmProvider(scenario, drafts);
    const t1 = threadByKey(scenario, 'T1');
    const input = extractInput({ ...t1, messages: [{ ...t1.messages[0]!, text: 'unknown' }] });
    await expect(provider.complete(request(input))).rejects.toMatchObject({ kind: 'missing_fixture', dispatched: false });
  });
});
