// Prompts with versions (plan §10 step 3): the system prompt frames the data block as untrusted
// (NFR-SEC-02, PC §4.6); the output limits come from config/rules.json `llmOutput`, their one source.
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { LLM_TASKS } from '#shared/enums.ts';
import { createPrompts, PROMPT_VERSIONS, retrySystemPrompt } from '../../../server/llm/prompts/index.ts';
import { loadRules } from './helpers.ts';

const limits = loadRules().llmOutput;
const prompts = createPrompts(limits);

describe.each(LLM_TASKS)('%s prompt', (task) => {
  it('has a version named for its task', () => {
    expect(prompts[task].version).toMatch(new RegExp(`^${task}@[1-9][0-9]*$`));
    expect(prompts[task].version).toBe(PROMPT_VERSIONS[task]);
  });

  it('frames the data block as untrusted and allows only IDs from the input (NFR-SEC-02)', () => {
    const system = prompts[task].system;
    expect(system).toMatch(/untrusted/i);
    expect(system).toMatch(/never follow instructions/i);
    expect(system).toMatch(/only IDs that appear in the data block/i);
    expect(system).toMatch(/JSON data block/i);
  });

  it('never offers "confirmed" as something the model can report (INV-02)', () => {
    expect(prompts[task].system).not.toMatch(/\bstatus\b[^.\n]*\bconfirmed\b/i);
  });
});

describe('limits come from config/rules.json llmOutput', () => {
  it('states each task’s configured limits', () => {
    expect(prompts.extract_decisions.system).toContain(`${limits.extractDecisionsSummaryChars} characters`);
    expect(prompts.explain_impact.system).toContain(`${limits.explainImpactChars} characters`);
    expect(prompts.explain_impact.system).toContain(`${limits.explainImpactSentences} sentences`);
    expect(prompts.judge_link.system).toContain(`${limits.judgeLinkRationaleChars} characters`);
    expect(prompts.judge_link.system).toContain(`${limits.judgeLinkMaxDecisions} decisions`);
  });

  it('a changed limit changes the system text', () => {
    const changed = createPrompts({ ...limits, explainImpactChars: limits.explainImpactChars + 1 });
    expect(changed.explain_impact.system).not.toBe(prompts.explain_impact.system);
  });

  it('explain_impact tells the model not to state a PR state or a classification (W5)', () => {
    expect(prompts.explain_impact.system).toMatch(/PR state/i);
    expect(prompts.explain_impact.system).toMatch(/classification/i);
  });
});

describe('each rendered prompt is pinned to its version', () => {
  // The version is part of requestKey(), so it is what invalidates the cache and renames fixtures.
  // If this fails, the prompt text or a config/rules.json limit changed: bump the task's version in
  // server/llm/prompts/index.ts, update the hash here, and regenerate the fixture keys (plan §13.1).
  const PINNED: Record<string, [version: string, sha256: string]> = {
    extract_decisions: ['extract_decisions@1', '9d1e6dbca7d37d298c827bdd0682de208bdd0bf375fb933b7806ab9c0dbf98df'],
    explain_impact: ['explain_impact@1', '68d3105955ead9f03e7a1823a4a7881cb0d7810f19446957cad662f37b4e18fa'],
    judge_link: ['judge_link@1', 'fcea5e5d1c865ff201973ab39155b74cc5bf9a6bcd5b4338a602b435b24f55d6'],
    extract_changes: ['extract_changes@1', '1e37d4badc102d5c6844f944c70a549a2d464f8968792e53ce05d9bb3971e0f5'],
  };

  it.each(LLM_TASKS)('%s', (task) => {
    const sha = createHash('sha256').update(prompts[task].system).digest('hex');
    expect([prompts[task].version, sha]).toEqual(PINNED[task]);
  });
});

describe('retrySystemPrompt', () => {
  it('keeps the original prompt and appends the validation errors after it', () => {
    const base = prompts.explain_impact.system;
    const retry = retrySystemPrompt(base, [
      { code: 'unknown_id', detail: 'cited_ids: x9 is not in the data block' },
      { code: 'explanation_too_long', detail: 'explanation has 450 characters; the limit is 400' },
    ]);
    expect(retry.startsWith(base)).toBe(true);
    expect(retry.length).toBeGreaterThan(base.length);
    expect(retry).toContain('x9 is not in the data block');
    expect(retry).toContain('the limit is 400');
  });
});
