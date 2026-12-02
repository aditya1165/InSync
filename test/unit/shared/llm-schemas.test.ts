// Every LLM output schema converts to a JSON Schema that strict Structured Outputs accepts (PC §4.6):
// all properties required, additionalProperties false, only supported keywords. Plus the D8 and INV-02 limits.
import { describe, expect, it } from 'vitest';
import { LLM_TASKS } from '#shared/enums.ts';
import { LLM_TASK_SCHEMAS, strictJsonSchema } from '#shared/llm/schemas.ts';

const SUPPORTED = new Set(['type', 'properties', 'required', 'additionalProperties', 'items', 'enum', 'const', 'anyOf', 'description', 'minItems', 'maxItems']);

function walk(node: unknown, path: string, visit: (n: Record<string, unknown>, p: string) => void) {
  if (Array.isArray(node)) return node.forEach((n, i) => walk(n, `${path}[${i}]`, visit));
  if (node === null || typeof node !== 'object') return;
  const obj = node as Record<string, unknown>;
  visit(obj, path);
  for (const [k, v] of Object.entries(obj)) {
    if (k === 'properties') for (const [pk, pv] of Object.entries(v as object)) walk(pv, `${path}.${pk}`, visit);
    else if (k === 'items' || k === 'anyOf') walk(v, `${path}.${k}`, visit);
  }
}

describe.each(LLM_TASKS)('%s output schema', (task) => {
  const schema = strictJsonSchema(task);

  it('has an object root', () => {
    expect(schema.type).toBe('object');
  });

  it('marks every property required and forbids additional properties, at every level', () => {
    walk(schema, '$', (n, p) => {
      if (n.type === 'object') {
        expect(n.additionalProperties, p).toBe(false);
        expect([...((n.required as string[]) ?? [])].sort(), p).toEqual(Object.keys((n.properties as object) ?? {}).sort());
      }
    });
  });

  it('uses only keywords strict mode supports (no string length limits; validators enforce them)', () => {
    walk(schema, '$', (n, p) => {
      for (const k of Object.keys(n)) expect(SUPPORTED.has(k), `${p}.${k}`).toBe(true);
    });
  });
});

describe('task contracts', () => {
  it('extract_decisions returns at most one candidate per thread (D8), never "confirmed" (INV-02)', () => {
    const out = LLM_TASK_SCHEMAS.extract_decisions.output;
    const candidate = { proposal_msg_id: 'm1', summary: 's', status: 'likely_agreed', agreement_msg_ids: ['m2'], change_msg_ids: [], mentioned_identifiers: [] };
    expect(out.safeParse({ candidates: [candidate] }).success).toBe(true);
    expect(out.safeParse({ candidates: [candidate, candidate] }).success).toBe(false);
    expect(out.safeParse({ candidates: [{ ...candidate, status: 'confirmed' }] }).success).toBe(false);
  });

  it('explain_impact input carries no PR state or classification (W5)', () => {
    const keys = JSON.stringify(Object.keys(LLM_TASK_SCHEMAS.explain_impact.input.shape)) + JSON.stringify(Object.keys(LLM_TASK_SCHEMAS.explain_impact.input.shape.pr.shape));
    expect(keys).not.toMatch(/state|merged|classification|breaking/i);
  });

  it('judge_link takes at most 8 candidate decisions', () => {
    const decision = { decision_id: 'd', summary: 's', messages: [] };
    const input = (n: number) => ({ pr: { id: 'p', number: 1, title: 't', changed_elements: [] }, decisions: Array.from({ length: n }, () => decision) });
    expect(LLM_TASK_SCHEMAS.judge_link.input.safeParse(input(8)).success).toBe(true);
    expect(LLM_TASK_SCHEMAS.judge_link.input.safeParse(input(9)).success).toBe(false);
  });

  it('has no URL or link field in any output (INV-14: model text never becomes a link)', () => {
    for (const task of LLM_TASKS) expect(JSON.stringify(strictJsonSchema(task))).not.toMatch(/url|href|link_/i);
  });
});
