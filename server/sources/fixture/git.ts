// Git-shaped helpers for the fixture GitHub adapter (and the fixture tools, WP7): blob SHAs as Git
// computes them, GitHub-style bare `@@` patches with their line counts, and deterministic synthetic
// commit SHAs for timeline pushes and merges.
import { createHash } from 'node:crypto';
import { structuredPatch } from 'diff';
import { canonicalJson } from '#shared/canonical.ts';

/** Git's blob SHA-1: sha1("blob <byte length>\0<content>"). */
export function gitBlobSha(content: string): string {
  return createHash('sha1').update(`blob ${Buffer.byteLength(content, 'utf8')}\0`).update(content, 'utf8').digest('hex');
}

export interface GeneratedPatch {
  /** Bare `@@` hunks as GitHub's files API returns them; null when nothing changed. */
  readonly patch: string | null;
  readonly additions: number;
  readonly deletions: number;
}

/** The patch from `before` to `after` (null = the file doesn't exist on that side), 3 lines of context. */
export function generatePatch(before: string | null, after: string | null): GeneratedPatch {
  const { hunks } = structuredPatch('a', 'b', before ?? '', after ?? '', '', '', { context: 3 });
  if (hunks.length === 0) return { patch: null, additions: 0, deletions: 0 };
  let additions = 0;
  let deletions = 0;
  const text = hunks.map((hunk) => {
    const oldStart = hunk.oldLines === 0 ? hunk.oldStart - 1 : hunk.oldStart;
    const newStart = hunk.newLines === 0 ? hunk.newStart - 1 : hunk.newStart;
    for (const line of hunk.lines) {
      if (line.startsWith('+')) additions += 1;
      else if (line.startsWith('-')) deletions += 1;
    }
    return [`@@ -${oldStart},${hunk.oldLines} +${newStart},${hunk.newLines} @@`, ...hunk.lines].join('\n');
  });
  return { patch: text.join('\n'), additions, deletions };
}

/** A deterministic 40-hex commit SHA for a synthetic commit described by `parts`. */
export function syntheticCommitSha(parts: unknown): string {
  return createHash('sha1').update(canonicalJson(['caac-synthetic-commit/1', parts]), 'utf8').digest('hex');
}
