// Identifier schemas shared by DTOs, config, fixtures and the store.
import { z } from 'zod';

export const personaIdSchema = z.string().regex(/^[a-z][a-z0-9_-]{0,31}$/, 'persona id: lowercase slug');
export type PersonaId = z.infer<typeof personaIdSchema>;

/** Decision identity is (channel, thread root ts); its display ID is DEC-n (design §4). */
export const decisionIdSchema = z.string().regex(/^DEC-[1-9][0-9]*$/, 'decision id: DEC-n');
export type DecisionId = z.infer<typeof decisionIdSchema>;

export const componentIdSchema = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/, 'component id: lowercase slug');
export type ComponentId = z.infer<typeof componentIdSchema>;

/** A task is a GitHub issue; its ID is the issue number (design §4 `task_component`). */
export const taskIdSchema = z.number().int().positive();
export type TaskId = z.infer<typeof taskIdSchema>;

export const prNumberSchema = z.number().int().positive();
export type PrNumber = z.infer<typeof prNumberSchema>;

/** Integer row IDs (decision versions, observations, assessments, review items, links, audit events). */
export const rowIdSchema = z.number().int().positive();
export type RowId = z.infer<typeof rowIdSchema>;

export const runIdSchema = z.uuid();
export type RunId = z.infer<typeof runIdSchema>;

export const slackChannelIdSchema = z.string().regex(/^[CGD][A-Z0-9]{2,}$/, 'Slack channel id');
export type SlackChannelId = z.infer<typeof slackChannelIdSchema>;

export const slackUserIdSchema = z.string().regex(/^[UW][A-Z0-9]{2,}$/, 'Slack user id');
export type SlackUserId = z.infer<typeof slackUserIdSchema>;

/** Slack message timestamp, which is also the message ID within a channel. */
export const slackTsSchema = z.string().regex(/^\d{10}\.\d{6}$/, 'Slack ts');
export type SlackTs = z.infer<typeof slackTsSchema>;

/** A Git object ID (SHA-1 today; SHA-256 allowed). */
export const gitShaSchema = z.string().regex(/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/, 'git sha');
export type GitSha = z.infer<typeof gitShaSchema>;

/** A SHA-256 hex digest (message, hunk and line digests; fact keys; request keys). */
export const sha256HexSchema = z.string().regex(/^[0-9a-f]{64}$/, 'sha256 hex');
export type Sha256Hex = z.infer<typeof sha256HexSchema>;

export const githubLoginSchema = z.string().regex(/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/, 'GitHub login');

export const isoDateTimeSchema = z.iso.datetime();
export type IsoDateTime = z.infer<typeof isoDateTimeSchema>;

/** A repository-relative file path: no leading slash, no `..` segments. */
export const repoPathSchema = z
  .string()
  .min(1)
  .refine((p) => !p.startsWith('/') && !p.split('/').includes('..'), 'repo-relative path without ..');

/** An endpoint path template such as /users/{id} (normalized by rules/ for matching, PC §4.5). */
export const pathTemplateSchema = z.string().regex(/^\/[^\s]*$/, 'endpoint path template');
