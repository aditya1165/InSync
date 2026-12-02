// Design §6 (D14): the fact key changes with each listed part, and not with the prompt version or model.
import { describe, expect, it } from 'vitest';
import { factKey, type FactKeyParts } from '../../../server/rules/factKey.ts';

const base: FactKeyParts = {
  contractDiffDigest: 'a'.repeat(64),
  hunkDigest: 'b'.repeat(64),
  componentBlobShas: [
    { path: 'frontend/src/components/A.tsx', blobSha: '1'.repeat(40) },
    { path: 'frontend/src/hooks/useA.ts', blobSha: '2'.repeat(40) },
  ],
  mappingVersion: 3,
  rulesVersion: 'r1',
};

describe('factKey', () => {
  it('is a 64-character lowercase hex SHA-256 and deterministic', () => {
    expect(factKey(base)).toMatch(/^[0-9a-f]{64}$/);
    expect(factKey(base)).toBe(factKey({ ...base }));
  });

  it.each([
    ['contract diff digest', { contractDiffDigest: 'c'.repeat(64) }],
    ['rule-used hunk digest', { hunkDigest: 'd'.repeat(64) }],
    ['component blob SHAs', { componentBlobShas: [{ path: 'frontend/src/components/A.tsx', blobSha: '3'.repeat(40) }, base.componentBlobShas[1]!] }],
    ['component paths', { componentBlobShas: [{ path: 'frontend/src/components/B.tsx', blobSha: '1'.repeat(40) }, base.componentBlobShas[1]!] }],
    ['mapping version', { mappingVersion: 4 }],
    ['rules version', { rulesVersion: 'r2' }],
  ] as const)('changes with the %s', (_name, change) => {
    expect(factKey({ ...base, ...change })).not.toBe(factKey(base));
  });

  it('does not depend on the order of the component files', () => {
    expect(factKey({ ...base, componentBlobShas: [...base.componentBlobShas].reverse() })).toBe(factKey(base));
  });

  it('ignores the prompt version and model (a prompt or model change never re-queues reviews, OV-10)', () => {
    const withPrompt = { ...base, promptVersion: 'explain_impact@9', model: 'another-model' } as FactKeyParts;
    expect(factKey(withPrompt)).toBe(factKey(base));
  });
});
