// Input builders (plan §10 step 1, NFR-CO-02) and per-thread pseudonyms (step 2): minimized inputs,
// stable pseudonyms, no real user IDs, time-independent IDs, and no PR state or classification in
// explain_impact (W5).
import { describe, expect, it } from 'vitest';
import { LLM_TASK_SCHEMAS } from '#shared/llm/schemas.ts';
import { buildExplainImpactInput, type ImpactFacts } from '../../../server/llm/inputs/explainImpact.ts';
import { buildExtractChangesInput } from '../../../server/llm/inputs/extractChanges.ts';
import { buildExtractDecisionsInput } from '../../../server/llm/inputs/extractDecisions.ts';
import { buildJudgeLinkInput, type JudgeLinkSource } from '../../../server/llm/inputs/judgeLink.ts';
import { assignThreadPseudonyms, replaceMentions } from '../../../server/llm/pseudonyms.ts';
import { agreedThread, hesitantThread, PROPOSER, REPLIER, THIRD, USER_IDS } from './helpers.ts';

describe('extract_decisions input', () => {
  it('matches the strict input schema', () => {
    expect(LLM_TASK_SCHEMAS.extract_decisions.input.safeParse(buildExtractDecisionsInput(hesitantThread()).input).success).toBe(true);
  });

  it('pseudonymizes authors per thread: the root author is M1, then authors in order of appearance', () => {
    const built = buildExtractDecisionsInput(hesitantThread());
    expect(built.input.thread.messages.map((m) => m.author)).toEqual(['M1', 'M2']);
    expect(built.pseudonyms.get('M1')).toBe(PROPOSER);
    expect(built.pseudonyms.get('M2')).toBe(REPLIER);
  });

  it('pseudonymizes reactors and mentioned users after the authors', () => {
    const built = buildExtractDecisionsInput(hesitantThread());
    const [root, reply] = built.input.thread.messages;
    expect(root?.reactions).toEqual([{ name: 'eyes', authors: ['M3'] }]);
    expect(reply?.text).toContain('<@M3>');
    expect(built.pseudonyms.get('M3')).toBe(THIRD);
  });

  it('never carries a real user ID anywhere in the input', () => {
    const json = JSON.stringify(buildExtractDecisionsInput(hesitantThread()).input);
    for (const id of USER_IDS) expect(json).not.toContain(id);
  });

  it('is stable: the same thread gives the same input and pseudonyms', () => {
    const a = buildExtractDecisionsInput(hesitantThread());
    const b = buildExtractDecisionsInput(hesitantThread());
    expect(b.input).toEqual(a.input);
    expect([...b.pseudonyms]).toEqual([...a.pseudonyms]);
  });

  it('pseudonyms are per thread: the same person can be M1 in one thread and M2 in another', () => {
    expect(buildExtractDecisionsInput(hesitantThread()).pseudonyms.get('M2')).toBe(REPLIER);
    expect(buildExtractDecisionsInput(agreedThread()).pseudonyms.get('M1')).toBe(REPLIER);
  });

  it('adding a reaction never renumbers the authors', () => {
    const thread = hesitantThread();
    const withReaction = { messages: [{ ...thread.messages[0]!, reactions: [{ name: 'eyes', users: ['UTEST00099'] }] }, thread.messages[1]!] };
    expect(buildExtractDecisionsInput(withReaction).input.thread.messages.map((m) => m.author)).toEqual(['M1', 'M2']);
  });

  it('uses request-local message IDs, so the input does not change when fixture times are rebased (C11, E-9)', () => {
    const day0 = buildExtractDecisionsInput(hesitantThread(1_700_000_000));
    const day30 = buildExtractDecisionsInput(hesitantThread(1_700_000_000 + 30 * 86_400));
    expect(day30.input).toEqual(day0.input);
    expect(JSON.stringify(day0.input)).not.toContain('1700000000');
  });

  it('maps every alias back to its source: messages to their ts, the thread to its root ts', () => {
    const thread = hesitantThread();
    const built = buildExtractDecisionsInput(thread);
    const [root, reply] = built.input.thread.messages;
    expect(root?.reply_to).toBeNull();
    expect(reply?.reply_to).toBe(root?.id);
    expect(built.aliases.get(root!.id)).toEqual({ kind: 'message', ts: thread.messages[0]!.ts, decisionId: null });
    expect(built.aliases.get(reply!.id)).toEqual({ kind: 'message', ts: thread.messages[1]!.ts, decisionId: null });
    expect(built.aliases.get(built.input.thread.thread_id)).toEqual({ kind: 'thread', rootTs: thread.messages[0]!.ts });
  });

  it('refuses an empty thread', () => {
    expect(() => buildExtractDecisionsInput({ messages: [] })).toThrow();
  });
});

describe('pseudonyms helpers', () => {
  it('assigns authors first, then mentioned users and reactors, in order of appearance', () => {
    const p = assignThreadPseudonyms([
      { user: 'UAA01', text: 'hi <@UCC01>', reactions: [{ users: ['UDD01'] }] },
      { user: 'UBB01', text: 'ok', reactions: [] },
    ]);
    expect([...p.mapping]).toEqual([
      ['M1', 'UAA01'],
      ['M2', 'UBB01'],
      ['M3', 'UCC01'],
      ['M4', 'UDD01'],
    ]);
    expect(p.pseudonymOf('UBB01')).toBe('M2');
  });

  it('replaces <@U…> and <@U…|label> mentions with pseudonyms', () => {
    expect(replaceMentions('cc <@UAA01> and <@UBB01|bea>', (id) => (id === 'UAA01' ? 'M1' : 'M2'))).toBe('cc <@M1> and <@M2>');
  });
});

const FILE = Array.from({ length: 40 }, (_, i) => `line ${i + 1}`).join('\n');

function facts(extra: Record<string, unknown> = {}): ImpactFacts {
  return {
    endpoint: { method: 'GET', path: '/accounts/{id}' },
    component: { name: 'AccountPanel' },
    pr: { number: 12, title: 'Rename fullName in the account response', ...extra },
    changedElements: [{ ref: 'ce:0', kind: 'renamed_field', old: 'fullName', new: 'displayLabel' }],
    citations: [{ ref: 'cit:0', path: 'web/src/AccountPanel.tsx', startLine: 20, endLine: 21, content: FILE }],
    uncertainReads: [{ ref: 'ur:0', path: 'web/src/AccountPanel.tsx', line: 2, content: FILE }],
  };
}

describe('explain_impact input', () => {
  it('matches the strict input schema', () => {
    expect(LLM_TASK_SCHEMAS.explain_impact.input.safeParse(buildExplainImpactInput(facts(), { excerptContextLines: 10 }).input).success).toBe(true);
  });

  it('never contains the PR state or a classification, even if the caller passes them (W5)', () => {
    const tainted = { ...facts({ state: 'merged', merged: true }), classification: 'breaking', prState: 'draft' } as unknown as ImpactFacts;
    const built = buildExplainImpactInput(tainted, { excerptContextLines: 10 });
    expect(Object.keys(built.input).sort()).toEqual(['changed_elements', 'citations', 'component', 'endpoint', 'pr', 'uncertain_reads']);
    expect(Object.keys(built.input.pr).sort()).toEqual(['id', 'number', 'title']);
    const json = JSON.stringify(built.input);
    for (const word of ['merged', 'breaking', 'draft', 'classification', 'state']) expect(json).not.toContain(word);
  });

  it('gives every item an ID and maps it back to the caller’s ref', () => {
    const built = buildExplainImpactInput(facts(), { excerptContextLines: 10 });
    const ids = [built.input.pr.id, ...built.input.changed_elements.map((e) => e.id), ...built.input.citations.map((c) => c.id), ...built.input.uncertain_reads.map((u) => u.id)];
    expect(new Set(ids).size).toBe(4);
    expect(built.aliases.get(built.input.pr.id)).toEqual({ kind: 'pr', number: 12 });
    expect(built.aliases.get(built.input.changed_elements[0]!.id)).toEqual({ kind: 'changed_element', ref: 'ce:0' });
    expect(built.aliases.get(built.input.citations[0]!.id)).toEqual({ kind: 'citation', ref: 'cit:0' });
    expect(built.aliases.get(built.input.uncertain_reads[0]!.id)).toEqual({ kind: 'uncertain_read', ref: 'ur:0' });
  });

  it('cuts each citation excerpt to the cited lines ± the configured context, with line numbers', () => {
    const built = buildExplainImpactInput(facts(), { excerptContextLines: 3 });
    const citation = built.input.citations[0]!;
    expect([citation.start_line, citation.end_line]).toEqual([20, 21]);
    const lines = citation.excerpt.split('\n');
    expect(lines).toHaveLength(2 + 2 * 3);
    expect(lines[0]).toMatch(/^17\b.*line 17$/);
    expect(lines.at(-1)).toMatch(/^24\b.*line 24$/);
    expect(citation.excerpt).not.toContain('line 25');
  });

  it('clips the excerpt at the start and end of the file', () => {
    const built = buildExplainImpactInput(facts(), { excerptContextLines: 10 });
    const read = built.input.uncertain_reads[0]!;
    expect(read.line).toBe(2);
    expect(read.excerpt.split('\n')[0]).toMatch(/^1\b.*line 1$/);
    expect(read.excerpt.split('\n')).toHaveLength(12);
  });
});

function judgeSource(decisionCount: number): JudgeLinkSource {
  return {
    pr: { number: 7, title: 'Format timestamps', changedElements: [{ ref: 'ce:0', kind: 'added_field', old: null, new: 'createdAt' }] },
    decisions: Array.from({ length: decisionCount }, (_, i) => ({
      decisionId: `DEC-${i + 1}`,
      summary: `Decision ${i + 1}`,
      messages: [{ ts: `17000000${i}0.000100`, text: `message for decision ${i + 1}` }],
    })),
  };
}

describe('judge_link input', () => {
  it('matches the strict input schema', () => {
    expect(LLM_TASK_SCHEMAS.judge_link.input.safeParse(buildJudgeLinkInput(judgeSource(2), { maxDecisions: 8 }).input).success).toBe(true);
  });

  it('carries one PR plus the decisions, with request-local IDs mapped back to DEC-n and message ts', () => {
    const source = judgeSource(2);
    const built = buildJudgeLinkInput(source, { maxDecisions: 8 });
    const [d1, d2] = built.input.decisions;
    expect(built.aliases.get(d1!.decision_id)).toEqual({ kind: 'decision', decisionId: 'DEC-1' });
    expect(built.aliases.get(d2!.messages[0]!.id)).toEqual({ kind: 'message', ts: source.decisions[1]!.messages[0]!.ts, decisionId: 'DEC-2' });
    expect(JSON.stringify(built.input)).not.toMatch(/DEC-\d|17000000/);
    const ids = [built.input.pr.id, ...built.input.pr.changed_elements.map((e) => e.id), ...built.input.decisions.flatMap((d) => [d.decision_id, ...d.messages.map((m) => m.id)])];
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('refuses more decisions than the configured maximum, or none', () => {
    expect(() => buildJudgeLinkInput(judgeSource(9), { maxDecisions: 8 })).toThrow();
    expect(() => buildJudgeLinkInput(judgeSource(3), { maxDecisions: 2 })).toThrow();
    expect(() => buildJudgeLinkInput(judgeSource(0), { maxDecisions: 8 })).toThrow();
  });
});

describe('extract_changes input (Should)', () => {
  it('gives every hunk a request-local ID mapped back to its ref', () => {
    const built = buildExtractChangesInput({
      endpoint: { method: 'GET', path: '/accounts/{id}' },
      hunks: [{ ref: 'h:serializer.ts:0', path: 'api/serializer.ts', lines: ['-  fullName: a.name,', '+  displayLabel: a.name,'] }],
    });
    expect(LLM_TASK_SCHEMAS.extract_changes.input.safeParse(built.input).success).toBe(true);
    const hunk = built.input.hunks[0]!;
    expect(hunk.lines).toHaveLength(2);
    expect(built.aliases.get(hunk.hunk_id)).toEqual({ kind: 'hunk', ref: 'h:serializer.ts:0' });
  });
});
