// Evidence digests (plan §8 step 5; C5, V3, OV5-4, X9). SHA-256 over canonical JSON; never text in storage.
//
// - Per-message digest: the message as evidence: author, text and reactions (a "reaction" evidence role
//   cites a message's reactions). It contains no timestamp and no message ID, so the baseline's
//   precomputed digests (A-7) hold after a reset at any time (wp0-completion-note §3.2 item 5).
// - messageDigests(): ts → digest for a read thread. A deleted message has no entry: a deleted reply is
//   missing from the read, and a deleted root's placeholder is skipped, so "Deleted in Slack" is derived
//   from absence either way (X9).
// - Hunk and line-range digests: content only; callers pair them with the path and index. Line ranges
//   normalize CRLF to LF first, so a checkout's line endings never change a citation digest (like A-7 and
//   E-9 for messages: the digest depends on the content alone); an empty file has no lines.
import { isDeletedPlaceholder, normalizeReactions, sha256 } from './fingerprints.ts';
import type { SlackMessage } from './ports.ts';
import { compareSlackTs } from './slackTime.ts';

export function messageDigest(message: SlackMessage): string {
  return sha256(['caac-message/1', { user: message.user, text: message.text, reactions: normalizeReactions(message.reactions) }]);
}

/** Message ts → digest for every message of a read thread except deletion placeholders. */
export function messageDigests(messages: readonly SlackMessage[]): Record<string, string> {
  const digests: Record<string, string> = {};
  for (const m of [...messages].sort((a, b) => compareSlackTs(a.ts, b.ts))) {
    if (!isDeletedPlaceholder(m)) digests[m.ts] = messageDigest(m);
  }
  return digests;
}

/** GitHub's bare `@@` hunks of a file patch, each with its lines (incl. "\ No newline at end of file"). */
export function splitHunks(patch: string): string[] {
  const hunks: string[][] = [];
  for (const line of patch.split('\n')) {
    if (line.startsWith('@@')) hunks.push([line]);
    else if (hunks.length > 0) hunks.at(-1)?.push(line);
  }
  return hunks.map((lines) => {
    while (lines.length > 1 && lines.at(-1) === '') lines.pop();
    return lines.join('\n');
  });
}

export function hunkDigest(hunk: string): string {
  return sha256(['caac-hunk/1', hunk]);
}

/** Digest of lines start..end (1-based, inclusive) of a file; null when the range is outside the file. */
export function lineRangeDigest(content: string, start: number, end: number): string | null {
  const normalized = content.replace(/\r\n/g, '\n');
  if (normalized === '') return null;
  const lines = normalized.split('\n');
  if (normalized.endsWith('\n')) lines.pop();
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 1 || end < start || end > lines.length) return null;
  return sha256(['caac-lines/1', lines.slice(start - 1, end)]);
}
