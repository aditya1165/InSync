// §14.16 (contract half): one requestKey() for the cache, fixtures and variants (C11, INV-25).
import { describe, expect, it } from 'vitest';
import { requestKey, type RequestKeyParts } from '../../../server/llm/requestKey.ts';

const base: RequestKeyParts = {
  task: 'extract_decisions',
  promptVersion: 'extract_decisions@1',
  model: 'fixture-model-1',
  input: { thread: { thread_id: 't', messages: [{ id: 'm1', author: 'M1', text: 'hi', reply_to: null, reactions: [] }] } },
};

describe('requestKey', () => {
  it('is a 64-character lowercase hex SHA-256', () => {
    expect(requestKey(base)).toMatch(/^[0-9a-f]{64}$/);
  });

  it('is stable across object-key order, at every depth', () => {
    const reordered: RequestKeyParts = {
      model: base.model,
      input: { thread: { messages: [{ reactions: [], reply_to: null, text: 'hi', author: 'M1', id: 'm1' }], thread_id: 't' } },
      promptVersion: base.promptVersion,
      task: base.task,
    };
    expect(requestKey(reordered)).toBe(requestKey(base));
  });

  it('differs by task, inputs, prompt version and model', () => {
    const k = requestKey(base);
    expect(requestKey({ ...base, task: 'judge_link' })).not.toBe(k);
    expect(requestKey({ ...base, promptVersion: 'extract_decisions@2' })).not.toBe(k);
    expect(requestKey({ ...base, model: 'other-model' })).not.toBe(k);
    expect(requestKey({ ...base, input: { thread: { thread_id: 't2', messages: [] } } })).not.toBe(k);
  });

  it('keeps array order significant (message order is part of the input)', () => {
    const a = { ...base, input: { ids: ['m1', 'm2'] } };
    const b = { ...base, input: { ids: ['m2', 'm1'] } };
    expect(requestKey(a)).not.toBe(requestKey(b));
  });
});
