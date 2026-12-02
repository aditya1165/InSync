// Text helpers shared by the rules: digests, endpoint path templates and exact identifier search. Pure.
import { createHash } from 'node:crypto';
import { canonicalJson } from '#shared/canonical.ts';

export function sha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

/** SHA-256 of a value's canonical JSON, tagged with a format name so different digests never collide. */
export function digestOf(format: string, value: unknown): string {
  return sha256Hex(canonicalJson([format, value]));
}

/**
 * Endpoint paths compare as normalized templates (PC §4.5): `/users/{id}`, `/users/:id`, `/users/<id>`
 * and `/users/${id}` are all `/users/{}`. Query strings and a trailing slash are ignored.
 */
export function normalizePathTemplate(path: string): string {
  let p = path.split(/[?#]/)[0] ?? '';
  p = p
    .replace(/\$\{[^}]*\}/g, '{}')
    .replace(/\{[^}]*\}/g, '{}')
    .replace(/<[^>]*>/g, '{}')
    .replace(/(^|\/):[A-Za-z_][A-Za-z0-9_]*/g, '$1{}');
  return p.length > 1 ? p.replace(/\/+$/, '') : p;
}

/** Slack escapes &, < and > in message text. */
export function decodeSlackEntities(text: string): string {
  return text.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}

/** Every path-like token in free text (PR titles and bodies, diffs, Slack messages), normalized. */
export function pathMentions(text: string): Set<string> {
  const found = new Set<string>();
  // A full URL keeps only its path: https://host:3000/users/{id} → /users/{id}.
  const withoutHosts = decodeSlackEntities(text).replace(/\bhttps?:\/\/[^/\s]+(?=\/)/gi, ' ');
  for (const match of withoutHosts.matchAll(/(?<![\w$/.~%-])\/[A-Za-z0-9_\-.~%{}:<>$/]*/g)) {
    const token = match[0].replace(/[.,:;]+$/, '');
    if (token.startsWith('//') || token.length < 2) continue;
    found.add(normalizePathTemplate(token));
  }
  return found;
}

/** Escapes every RegExp metacharacter. */
export const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const escape = escapeRegExp;

/**
 * A repository path mentioned in free text, bounded so that a longer path doesn't count: the path itself
 * or a file under it, not preceded or followed by more path characters.
 */
export function containsRepoPath(text: string, path: string): boolean {
  const p = path.replace(/\/+$/, '');
  if (p === '') return false;
  return new RegExp(`(?<![A-Za-z0-9_.\\-/])${escape(p)}(?:/[A-Za-z0-9_.\\-/]*)?(?![A-Za-z0-9_\\-/]|\\.[A-Za-z0-9])`).test(text);
}

/** Exact search for an identifier: not part of a longer identifier on either side. */
export function containsIdentifier(text: string, identifier: string, caseInsensitive = false): boolean {
  if (identifier === '') return false;
  return new RegExp(`(?<![A-Za-z0-9_$])${escape(identifier)}(?![A-Za-z0-9_$])`, caseInsensitive ? 'i' : '').test(text);
}

/** `DEC-12` but not `DEC-123` or `XDEC-12`. */
export function containsDecisionId(text: string, decisionId: string): boolean {
  return new RegExp(`(?<![A-Za-z0-9-])${escape(decisionId)}(?![0-9])`, 'i').test(text);
}

/** The `+` and `-` lines of a unified-diff patch (hunk bodies only; headers and markers skipped). */
export function patchChangedLines(patch: string): string[] {
  const lines: string[] = [];
  let inHunk = false;
  for (const line of patch.split('\n')) {
    if (line.startsWith('@@')) {
      inHunk = true;
      continue;
    }
    if (inHunk && (line.startsWith('+') || line.startsWith('-'))) lines.push(line);
  }
  return lines;
}
