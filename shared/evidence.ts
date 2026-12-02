// Evidence references (PC §4.9 `EvidenceRef` types, plus `slack_thread` for a decision's whole thread)
// and the excerpts `GET /api/evidence/:ref` returns. A ref carries IDs only; the server builds every URL
// from them, for allowlisted hosts only (INV-14), and resolves a ref only through authorized app records
// (design §8, R2-11).
import { z } from 'zod';
import { canonicalJson } from './canonical.ts';
import {
  gitShaSchema,
  pathTemplateSchema,
  prNumberSchema,
  repoPathSchema,
  slackChannelIdSchema,
  slackTsSchema,
} from './ids.ts';
import { httpMethodSchema, prStateSchema } from './enums.ts';

export const evidenceRefSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('slack_msg'), channel: slackChannelIdSchema, ts: slackTsSchema }),
  z.strictObject({ kind: z.literal('slack_thread'), channel: slackChannelIdSchema, rootTs: slackTsSchema }),
  z.strictObject({ kind: z.literal('pr'), number: prNumberSchema }),
  z.strictObject({
    kind: z.literal('pr_hunk'),
    number: prNumberSchema,
    headSha: gitShaSchema,
    path: repoPathSchema,
    hunkIndex: z.number().int().nonnegative(),
  }),
  z
    .strictObject({
      kind: z.literal('file_lines'),
      path: repoPathSchema,
      /** The component commit that was inspected, which may differ from the PR head (design §6). */
      sha: gitShaSchema,
      start: z.number().int().positive(),
      end: z.number().int().positive(),
    })
    .refine((r) => r.start <= r.end, { message: 'start must not be after end', path: ['end'] }),
  z.strictObject({ kind: z.literal('contract_op'), sha: gitShaSchema, method: httpMethodSchema, path: pathTemplateSchema }),
]);
export type EvidenceRef = z.infer<typeof evidenceRefSchema>;
export type EvidenceRefKind = EvidenceRef['kind'];

/** The `:ref` path segment: base64url of the ref's canonical JSON. Unambiguous and URL-safe. */
export function encodeEvidenceRef(ref: EvidenceRef): string {
  const bytes = new TextEncoder().encode(canonicalJson(evidenceRefSchema.parse(ref)));
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/**
 * Inverse of encodeEvidenceRef. Returns null for anything that isn't a valid ref in its canonical
 * encoding, so each ref has exactly one `:ref` string (caches, study logs and limits key on it).
 */
export function decodeEvidenceRef(encoded: string): EvidenceRef | null {
  if (!/^[A-Za-z0-9_-]+$/.test(encoded)) return null;
  try {
    const padded = encoded.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (encoded.length % 4)) % 4);
    const binary = atob(padded);
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    const parsed = evidenceRefSchema.safeParse(JSON.parse(new TextDecoder().decode(bytes)));
    if (!parsed.success) return null;
    return encodeEvidenceRef(parsed.data) === encoded ? parsed.data : null;
  } catch {
    return null;
  }
}

// ── Excerpts (content fetched through sources/ and its TTL cache; never stored, NFR-PR-03) ──────────
const authorSchema = z.object({
  /** Roster persona when the author is in the roster; otherwise null. */
  personaId: z.string().nullable(),
  displayName: z.string(),
});

export const slackExcerptMessageSchema = z.object({
  ts: slackTsSchema,
  author: authorSchema,
  text: z.string(),
  edited: z.boolean(),
  /** Slack reports the message deleted (X9). */
  deleted: z.boolean(),
  reactions: z.array(z.object({ name: z.string(), users: z.array(authorSchema) })),
});

export const excerptSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('slack'), messages: z.array(slackExcerptMessageSchema) }),
  z.object({
    kind: z.literal('code'),
    path: repoPathSchema,
    sha: gitShaSchema,
    lines: z.array(z.object({ no: z.number().int().positive(), text: z.string(), highlight: z.boolean() })),
  }),
  z.object({
    kind: z.literal('diff'),
    path: repoPathSchema,
    header: z.string(),
    lines: z.array(
      z.object({
        type: z.enum(['add', 'remove', 'context']),
        text: z.string(),
        oldNo: z.number().int().positive().nullable(),
        newNo: z.number().int().positive().nullable(),
      }),
    ),
  }),
  z.object({
    kind: z.literal('contract'),
    method: httpMethodSchema,
    path: pathTemplateSchema,
    lines: z.array(z.object({ type: z.enum(['add', 'remove', 'context']), text: z.string() })),
  }),
  z.object({ kind: z.literal('pr'), number: prNumberSchema, title: z.string(), state: prStateSchema }),
]);
export type Excerpt = z.infer<typeof excerptSchema>;
