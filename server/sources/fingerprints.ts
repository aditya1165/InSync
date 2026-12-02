// Normalization and fingerprints (plan §8 step 5; design §4 `source_observation`, §9 item 4; R2-3, OV-1,
// OV4-12, OV5-10). A fingerprint is a SHA-256 over canonical JSON of the subject's normalized content:
//   thread    — every message (root first): its time relative to the root, author, text, an edited
//               flag, reactions (sorted), and whether it is a deletion placeholder
//   PR        — head SHA, title, body, state, base branch and the files patch
//   component — the component's paths with their blob SHAs at default-branch head (null = missing)
// None depends on an absolute time, so a fixture fingerprint precomputed by the fixture tools (A-7)
// still matches after a reset at any time (E-9).
import { createHash } from 'node:crypto';
import { canonicalJson } from '#shared/canonical.ts';
import type { PullDetail, PullFile, SlackMessage, TreeEntry } from './ports.ts';
import { compareSlackTs } from './slackTime.ts';

/** Slack's placeholder for a deleted root that still has replies. Provisional until E-1. */
export const DELETED_PLACEHOLDER_SUBTYPE = 'tombstone';

export function isDeletedPlaceholder(message: SlackMessage): boolean {
  return message.subtype === DELETED_PLACEHOLDER_SUBTYPE;
}

export function sha256(value: unknown): string {
  return createHash('sha256').update(canonicalJson(value), 'utf8').digest('hex');
}

const byString = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Reactions as a set: sorted by name, each with its users sorted and deduplicated; empty ones dropped. */
export function normalizeReactions(reactions: SlackMessage['reactions']): Array<{ name: string; users: string[] }> {
  return reactions
    .map((r) => ({ name: r.name, users: [...new Set(r.users)].sort(byString) }))
    .filter((r) => r.users.length > 0)
    .sort((a, b) => byString(a.name, b.name));
}

export interface NormalizedMessage {
  /** Seconds after the root, then the six-digit ts suffix ("0.000100" for the root itself). */
  readonly at: string;
  readonly user: string;
  readonly text: string;
  readonly edited: boolean;
  readonly deleted: boolean;
  readonly reactions: ReadonlyArray<{ readonly name: string; readonly users: readonly string[] }>;
}

/** A thread's messages in ts order with times relative to the root. */
export function normalizeThread(messages: readonly SlackMessage[]): NormalizedMessage[] {
  const ordered = [...messages].sort((a, b) => compareSlackTs(a.ts, b.ts));
  const root = ordered[0];
  if (!root) return [];
  const rootSeconds = Number(root.ts.split('.')[0]);
  return ordered.map((m) => {
    const [seconds = '0', micros = '000000'] = m.ts.split('.');
    const deleted = isDeletedPlaceholder(m);
    return {
      at: `${Number(seconds) - rootSeconds}.${micros}`,
      user: deleted ? '' : m.user,
      text: deleted ? '' : m.text,
      edited: m.editedTs !== null,
      deleted,
      reactions: deleted ? [] : normalizeReactions(m.reactions),
    };
  });
}

export function threadFingerprint(messages: readonly SlackMessage[]): string {
  return sha256(['caac-thread-fp/1', normalizeThread(messages)]);
}

export function prFingerprint(pull: PullDetail, files: readonly PullFile[]): string {
  const normalizedFiles = [...files]
    .sort((a, b) => byString(a.path, b.path))
    .map((f) => [f.path, f.status, f.previousPath, f.additions, f.deletions, f.patch]);
  return sha256([
    'caac-pr-fp/1',
    { headSha: pull.headSha, title: pull.title, body: pull.body, state: pull.state, baseRef: pull.baseRef, files: normalizedFiles },
  ]);
}

export interface ComponentFile {
  readonly path: string;
  /** null: the path is missing at head (positive evidence: the mapping is outdated, V-25). */
  readonly blobSha: string | null;
}

/** A component's files at a tree: each mapped path's blob, or every file under a mapped directory. */
export function componentFiles(paths: readonly string[], tree: readonly TreeEntry[]): ComponentFile[] {
  const byPath = new Map(tree.map((e) => [e.path, e.blobSha]));
  const files = new Map<string, string | null>();
  for (const raw of paths) {
    const path = raw.replace(/\/+$/, '');
    const exact = byPath.get(path);
    if (exact !== undefined) {
      files.set(path, exact);
      continue;
    }
    const under = tree.filter((e) => e.path.startsWith(`${path}/`));
    if (under.length === 0) files.set(path, null);
    for (const e of under) files.set(e.path, e.blobSha);
  }
  return [...files].map(([path, blobSha]) => ({ path, blobSha })).sort((a, b) => byString(a.path, b.path));
}

export function componentFingerprint(files: readonly ComponentFile[]): string {
  const normalized = [...files].sort((a, b) => byString(a.path, b.path)).map((f) => [f.path, f.blobSha]);
  return sha256(['caac-component-fp/1', normalized]);
}
