// Git-shaped fixture helpers: blob SHAs, GitHub-style patches (applied back with jsdiff, as WP2 does)
// and synthetic commit SHAs.
import { applyPatch } from 'diff';
import { describe, expect, it } from 'vitest';
import { generatePatch, gitBlobSha, syntheticCommitSha } from '../../../server/sources/fixture/git.ts';
import { blobSha } from './synthetic.ts';

describe('gitBlobSha', () => {
  it('matches git hash-object', () => {
    expect(gitBlobSha('hello\n')).toBe('ce013625030ba8dba906f756967f9e9ca394464a');
    expect(gitBlobSha('')).toBe('e69de29bb2d1d6434b8b29ae775ad8c2e48c5391');
    expect(gitBlobSha('naïve – unicode\n')).toBe(blobSha('naïve – unicode\n'));
  });
});

describe('generatePatch', () => {
  it('produces bare @@ hunks with line counts for a modification', () => {
    const before = 'a\nb\nc\n';
    const after = 'a\nB\nc\nd\n';
    const result = generatePatch(before, after);
    expect(result).toEqual({ patch: '@@ -1,3 +1,4 @@\n a\n-b\n+B\n c\n+d', additions: 2, deletions: 1 });
    expect(applyPatch(before, result.patch ?? '')).toBe(after);
  });

  it('handles an added file, a removed file and no change', () => {
    expect(generatePatch(null, 'x\ny\n')).toEqual({ patch: '@@ -0,0 +1,2 @@\n+x\n+y', additions: 2, deletions: 0 });
    expect(generatePatch('x\n', null)).toEqual({ patch: '@@ -1,1 +0,0 @@\n-x', additions: 0, deletions: 1 });
    expect(generatePatch('same\n', 'same\n')).toEqual({ patch: null, additions: 0, deletions: 0 });
  });

  it('marks a missing newline at end of file, and still applies', () => {
    const result = generatePatch('a\nb\n', 'a\nc');
    expect(result.patch).toContain('\\ No newline at end of file');
    expect(result).toMatchObject({ additions: 1, deletions: 1 });
    expect(applyPatch('a\nb\n', result.patch ?? '')).toBe('a\nc');
  });

  it('splits distant changes into separate hunks', () => {
    const lines = Array.from({ length: 30 }, (_, i) => `line ${i + 1}`);
    const before = `${lines.join('\n')}\n`;
    const after = `${lines.map((l, i) => (i === 1 || i === 25 ? `${l} changed` : l)).join('\n')}\n`;
    const result = generatePatch(before, after);
    expect(result.patch?.match(/^@@ /gm)).toHaveLength(2);
    expect(applyPatch(before, result.patch ?? '')).toBe(after);
  });
});

describe('syntheticCommitSha', () => {
  it('is a deterministic 40-hex SHA that differs by its parts', () => {
    const a = syntheticCommitSha(['push', 10, { b: 1, a: 2 }]);
    expect(a).toMatch(/^[0-9a-f]{40}$/);
    expect(syntheticCommitSha(['push', 10, { a: 2, b: 1 }])).toBe(a);
    expect(syntheticCommitSha(['push', 11, { a: 2, b: 1 }])).not.toBe(a);
  });
});
