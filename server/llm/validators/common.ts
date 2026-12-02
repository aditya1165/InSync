// Helpers shared by the output validators (A-1). Error details go back to the model in the retry
// prompt, so they quote only short ID- or identifier-shaped tokens from the output, never free text;
// they are never logged (only their codes are).
import type { z } from 'zod';
import type { RulesConfig } from '#shared/config.ts';

export type LlmOutputLimits = RulesConfig['llmOutput'];

export type ValidationCode =
  | 'schema'
  | 'unknown_id'
  | 'summary_too_long'
  | 'explanation_too_long'
  | 'too_many_sentences'
  | 'no_citation'
  | 'unknown_identifier'
  | 'states_pr_state'
  | 'states_classification'
  | 'rationale_too_long'
  | 'duplicate_judgment'
  // notes: the output was accepted after a deterministic correction
  | 'downgraded_likely_agreed'
  | 'unresolved_after_reply'
  | 'dropped_identifier'
  | 'dropped_change'
  | 'deduplicated_next_actions';

export interface ValidationIssue {
  readonly code: ValidationCode;
  /** Safe for the retry prompt (IDs and identifier-like tokens only); never logged. */
  readonly detail: string;
}

export const issue = (code: ValidationCode, detail: string): ValidationIssue => ({ code, detail });

/** Quote a token from the output only if it is short and ID- or identifier-shaped. */
export function quote(token: string): string {
  return /^[\w.:/{}$-]{1,64}$/.test(token) ? `"${token}"` : 'a value';
}

export function schemaIssues(error: z.ZodError): ValidationIssue[] {
  return error.issues.map((i) => {
    const path = i.path.map(String).join('.') || 'output';
    // Unrecognized keys are named by the model; never echo them.
    const message = i.code === 'unrecognized_keys' ? 'unexpected properties' : i.message.replace(/[^\w .,:;<>=()|'"-]/g, '').slice(0, 160);
    return issue('schema', `${path}: ${message}`);
  });
}

/** Every request-local ID in an input: values of `id`, `thread_id`, `decision_id` and `hunk_id`. */
export function inputIds(input: unknown): Set<string> {
  const ids = new Set<string>();
  const visit = (v: unknown) => {
    if (Array.isArray(v)) v.forEach(visit);
    else if (v !== null && typeof v === 'object') {
      for (const [k, x] of Object.entries(v)) {
        if ((k === 'id' || k === 'thread_id' || k === 'decision_id' || k === 'hunk_id') && typeof x === 'string') ids.add(x);
        else visit(x);
      }
    }
  };
  visit(input);
  return ids;
}

/** All string values of an input, for "appears verbatim in the input" checks. */
export function inputText(input: unknown): string {
  const parts: string[] = [];
  const visit = (v: unknown) => {
    if (typeof v === 'string') parts.push(v);
    else if (Array.isArray(v)) v.forEach(visit);
    else if (v !== null && typeof v === 'object') Object.values(v).forEach(visit);
  };
  visit(input);
  return parts.join('\n');
}

export function unknownIds(field: string, ids: readonly string[], known: ReadonlySet<string>): ValidationIssue[] {
  return ids.filter((id) => !known.has(id)).map((id) => issue('unknown_id', `${field}: ${quote(id)} is not an ID in the data block`));
}

// ── identifier-like tokens (explain_impact: "no identifier-like token that isn't in the input") ──
const CODE_SPAN = /`([^`\n]+)`/g;
const IDENTIFIER_PATTERNS: readonly RegExp[] = [
  /(?<![\w}])\/[A-Za-z0-9_{}\-./]*[A-Za-z0-9_}]/g, // endpoint or file paths: /accounts/{id}
  /\b[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)+\b/g, // dotted access: account.fullName, Panel.tsx
  /\b[A-Za-z][A-Za-z0-9]*(?:_[A-Za-z0-9]+)+\b/g, // snake_case, SCREAMING_SNAKE
  /\b[a-z][a-z0-9]*[A-Z][A-Za-z0-9]*\b/g, // camelCase
  /\b[A-Z][a-z0-9]+[A-Z][A-Za-z0-9]*\b/g, // PascalCase with two or more humps
];
/** Product names that look like identifiers but name no field or code (kept deliberately short). */
const NOT_IDENTIFIERS = new Set(['GitHub', 'OpenAPI', 'JavaScript', 'TypeScript']);
/** Dotted abbreviations such as e.g and i.e have only one-letter parts. */
const isAbbreviation = (token: string) => token.includes('.') && token.split('.').every((p) => p.length === 1);

export function identifierTokens(text: string): string[] {
  const tokens = new Set<string>();
  // A code span may join separate input facts (`GET /accounts/{id}`): each whitespace-separated part
  // must appear in the input, not the span as a whole.
  for (const m of text.matchAll(CODE_SPAN)) for (const part of m[1]!.split(/\s+/)) tokens.add(part);
  for (const re of IDENTIFIER_PATTERNS) for (const m of text.matchAll(re)) tokens.add(m[0]);
  return [...tokens].filter((t) => t.length > 0 && !NOT_IDENTIFIERS.has(t) && !isAbbreviation(t));
}

/** Sentences: text split after . ! or ? followed by whitespace, so dots inside identifiers don't count. */
const ABBREVIATIONS = /\b(e\.g|i\.e|etc|vs)\./gi;

export function sentenceCount(text: string): number {
  return text
    .replace(ABBREVIATIONS, '$1')
    .trim()
    .split(/(?<=[.!?])\s+/)
    .filter((s) => s.length > 0).length;
}

// ── W5: an explanation never states the PR state or the classification ─────────────────────────
const PR_STATE_WORDING = /\b(?:open|opened|reopened|draft|drafts|merge|merged|merges|merging|unmerged|closed)\b/i;
const CLASSIFICATION_WORDING = /\b(?:breaking|backwards?[ -](?:in)?compatib\w*)\b/i;

export function w5Issues(text: string): ValidationIssue[] {
  const prose = text.replace(CODE_SPAN, ' '); // a quoted identifier may contain such a word
  const out: ValidationIssue[] = [];
  const state = prose.match(PR_STATE_WORDING);
  if (state) out.push(issue('states_pr_state', `the explanation says "${state[0]}"; never state the PR state`));
  const classification = prose.match(CLASSIFICATION_WORDING);
  if (classification) out.push(issue('states_classification', `the explanation says "${classification[0]}"; never state a classification`));
  return out;
}
