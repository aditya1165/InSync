// The fact key (design §6, D14): an assessment's identity is (PR, component, fact key).
//   sha256(contractDiffDigest ‖ hunkDigest ‖ componentBlobSHAs ‖ mapping_version ‖ rulesVersion)
// It changes only with the facts the rules used. The prompt version and model are not in it, so
// changing them regenerates the explanation without re-opening reviews (OV-10, OV4-9). The parts are
// joined as canonical JSON (not raw concatenation), so no two different part lists collide.
import { createHash } from 'node:crypto';
import { canonicalJson } from '#shared/canonical.ts';

const KEY_FORMAT = 'caac-fact-key/1';

export interface FactKeyParts {
  /** Digest of the mapped operation's contract diff, patch base → head. */
  readonly contractDiffDigest: string;
  /** Digest of the hunks the rules used. */
  readonly hunkDigest: string;
  /** The component's file blob SHAs at default-branch head, by path. Order doesn't matter. */
  readonly componentBlobShas: ReadonlyArray<{ readonly path: string; readonly blobSha: string }>;
  readonly mappingVersion: number;
  readonly rulesVersion: string;
}

export function factKey(parts: FactKeyParts): string {
  const blobs = [...parts.componentBlobShas]
    .map((b) => [b.path, b.blobSha] as const)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const payload = canonicalJson([KEY_FORMAT, parts.contractDiffDigest, parts.hunkDigest, blobs, parts.mappingVersion, parts.rulesVersion]);
  return createHash('sha256').update(payload, 'utf8').digest('hex');
}
