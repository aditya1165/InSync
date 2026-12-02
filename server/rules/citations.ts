// Receiver-traced citations (design §6 citations; C4, D20, INV-09, FR-IE-03). Pure.
//
// For each changed field, the component files at head are searched for a read: `<recv>.field`,
// `<recv>?.field`, `<recv>['field']` or destructuring `{ field }` from `<recv>`, where `<recv>` is one of
// the mapping's response identifiers. A read on another receiver, or a match only in a comment, a string
// or a bare identifier, is an uncertain read ("Impact uncertain" with the line). A small lexer separates
// code from comments and strings; when it is unsure it errs towards "uncertain", never towards a citation.
import type { Citation } from '#shared/dto/cards.ts';
import type { EvidenceRef } from '#shared/evidence.ts';
import type { HttpMethod } from '#shared/enums.ts';
import { escapeRegExp, normalizePathTemplate, sha256Hex } from './text.ts';

export interface ComponentFile {
  readonly path: string;
  readonly content: string;
  readonly blobSha: string;
}

export interface CitationInput {
  readonly files: readonly ComponentFile[];
  /** The component commit inspected (default-branch head), which may differ from the PR head. */
  readonly componentSha: string;
  /** The mapping's response identifiers for the endpoint (variable or hook names, D20). */
  readonly responseIdentifiers: readonly string[];
  /** Changed field paths to look for ("name", "address.city", "items[].id"). */
  readonly fields: readonly string[];
  /**
   * Operations a PR removed, moved or re-methoded: a call to the old path in code (a string literal) is a
   * citation, so a removed endpoint or a changed method can reach Breaking (owner decision 2026-12-01).
   * A path only in a comment or a template literal stays out: no citation, "Impact uncertain".
   */
  readonly endpoints?: ReadonlyArray<{ readonly method: HttpMethod; readonly path: string }>;
}

/** Shaped like the card's `uncertainReads[]` entry: a read on another receiver, or a comment/string/bare match. */
export interface UncertainReadFact {
  readonly field: string;
  readonly receiver: string | null;
  readonly path: string;
  readonly line: number;
  readonly ref: EvidenceRef;
}

export interface CitationResult {
  readonly citations: Citation[];
  readonly uncertainReads: UncertainReadFact[];
}

// ── Lexer ───────────────────────────────────────────────────────────────────────────────────────────

interface Tok {
  readonly kind: 'ident' | 'punct' | 'string' | 'other';
  readonly value: string;
  readonly start: number;
}

interface Region {
  readonly text: string;
  readonly start: number;
  /** Index of the string token this region belongs to, if any (bracket accessors consume it). */
  readonly token: number | null;
}

const REGEX_KEYWORDS = new Set(['return', 'typeof', 'case', 'do', 'else', 'in', 'of', 'new', 'delete', 'void', 'throw', 'instanceof', 'yield', 'await']);

function lex(src: string, jsx: boolean): { tokens: Tok[]; regions: Region[] } {
  const tokens: Tok[] = [];
  const regions: Region[] = [];
  const templateDepths: number[] = [];
  /** JSX (.tsx/.jsx only): the brace depth at which each open element's children live. */
  const elements: number[] = [];
  let depth = 0;
  let i = 0;
  const n = src.length;

  /** JSX text runs until the next tag or expression; quotes in it ("Don't") are just text. */
  const jsxText = (from: number): number => {
    let j = from;
    while (j < n && src[j] !== '<' && src[j] !== '{') j++;
    regions.push({ text: src.slice(from, j), start: from, token: null });
    return j;
  };

  /** Scan template text from `from` until "`" (end) or "${" (an expression); returns the next index. */
  const template = (from: number): number => {
    let j = from;
    while (j < n && src[j] !== '`' && !(src[j] === '$' && src[j + 1] === '{')) j += src[j] === '\\' ? 2 : 1;
    regions.push({ text: src.slice(from, Math.min(j, n)), start: from, token: null });
    if (j >= n) return n;
    if (src[j] === '`') {
      tokens.push({ kind: 'other', value: '`', start: j });
      return j + 1;
    }
    templateDepths.push(depth);
    return j + 2;
  };

  while (i < n) {
    const c = src[i]!;
    if (/\s/.test(c)) {
      i++;
    } else if (c === '/' && src[i + 1] === '/') {
      const end = src.indexOf('\n', i);
      const stop = end < 0 ? n : end;
      regions.push({ text: src.slice(i, stop), start: i, token: null });
      i = stop;
    } else if (c === '/' && src[i + 1] === '*') {
      const end = src.indexOf('*/', i + 2);
      const stop = end < 0 ? n : end + 2;
      regions.push({ text: src.slice(i, stop), start: i, token: null });
      i = stop;
    } else if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < n && src[j] !== c && src[j] !== '\n') j += src[j] === '\\' ? 2 : 1;
      tokens.push({ kind: 'string', value: src.slice(i + 1, Math.min(j, n)), start: i });
      regions.push({ text: src.slice(i + 1, Math.min(j, n)), start: i + 1, token: tokens.length - 1 });
      i = j < n && src[j] === c ? j + 1 : j;
    } else if (c === '`') {
      i = template(i + 1);
    } else if (c === '}' && templateDepths.length > 0 && templateDepths[templateDepths.length - 1] === depth) {
      templateDepths.pop();
      i = template(i + 1);
    } else if (/[A-Za-z_$]/.test(c)) {
      const m = /^[A-Za-z_$][\w$]*/.exec(src.slice(i))![0];
      tokens.push({ kind: 'ident', value: m, start: i });
      i += m.length;
    } else if (/[0-9]/.test(c)) {
      const m = /^[0-9][\w.]*/.exec(src.slice(i))![0];
      tokens.push({ kind: 'other', value: m, start: i });
      i += m.length;
    } else if (c === '?' && src[i + 1] === '.' && !/[0-9]/.test(src[i + 2] ?? '')) {
      tokens.push({ kind: 'punct', value: '?.', start: i });
      i += 2;
    } else if (c === '.' && src[i + 1] === '.' && src[i + 2] === '.') {
      tokens.push({ kind: 'punct', value: '...', start: i });
      i += 3;
    } else if (c === '/' && regexAllowed(tokens, src, i)) {
      let j = i + 1;
      let inClass = false;
      while (j < n && src[j] !== '\n') {
        if (src[j] === '\\') {
          j += 2;
          continue;
        }
        if (src[j] === '[') inClass = true;
        else if (src[j] === ']') inClass = false;
        else if (src[j] === '/' && !inClass) break;
        j++;
      }
      if (j < n && src[j] === '/') {
        regions.push({ text: src.slice(i + 1, j), start: i + 1, token: null });
        j++;
        while (j < n && /[a-z]/.test(src[j]!)) j++;
        tokens.push({ kind: 'other', value: 'regex', start: i });
        i = j;
      } else {
        tokens.push({ kind: 'punct', value: '/', start: i });
        i++;
      }
    } else {
      if (c === '{') depth++;
      if (c === '}') depth--;
      tokens.push({ kind: 'punct', value: c, start: i });
      i++;
      if (!jsx) continue;
      if (c === '}' && elements.length > 0 && elements[elements.length - 1] === depth) {
        i = jsxText(i);
      } else if (c === '>' && src[i] !== '=') {
        const tag = jsxTagEnding(tokens);
        if (tag === 'open') elements.push(depth);
        if (tag === 'close') elements.pop();
        if (tag !== null && elements.length > 0 && elements[elements.length - 1] === depth) i = jsxText(i);
      }
    }
  }
  return { tokens, regions };
}

/**
 * Whether the `>` just pushed ends a JSX tag, and which kind. Walks back to the tag's `<` over
 * attributes (balanced braces skipped); a comparison, a generic or an arrow is not a tag.
 */
function jsxTagEnding(tokens: readonly Tok[]): 'open' | 'close' | 'self' | null {
  const end = tokens.length - 1;
  const gt = tokens[end]!;
  const before = tokens[end - 1];
  if (before !== undefined && before.kind === 'punct' && before.value === '=' && before.start === gt.start - 1) return null; // =>
  let braces = 0;
  for (let k = end - 1; k >= 0 && k >= end - 400; k--) {
    const t = tokens[k]!;
    if (t.kind !== 'punct') continue;
    if (t.value === '}') braces++;
    else if (t.value === '{') {
      if (braces === 0) return null;
      braces--;
    }
    if (braces > 0) continue;
    if (t.value === ';' || t.value === '(' || t.value === ')' || t.value === ',') return null;
    if (t.value !== '<') continue;
    const prev = tokens[k - 1];
    const next = tokens[k + 1];
    const prevIsValue =
      prev !== undefined &&
      ((prev.kind === 'ident' && !REGEX_KEYWORDS.has(prev.value)) || prev.kind === 'string' || prev.kind === 'other' || (prev.kind === 'punct' && (prev.value === ')' || prev.value === ']')));
    if (prevIsValue) return null;
    if (next === undefined) return null;
    if (next.kind === 'punct' && next.value === '/') return 'close';
    if (next === gt) return 'open'; // fragment <>
    if (next.kind !== 'ident') return null;
    return before !== undefined && before.kind === 'punct' && before.value === '/' && before.start === gt.start - 1 ? 'self' : 'open';
  }
  return null;
}

function regexAllowed(tokens: readonly Tok[], src: string, i: number): boolean {
  if (src[i + 1] === '>') return false; // JSX self-closing "/>"
  const prev = tokens[tokens.length - 1];
  if (prev === undefined) return true;
  if (prev.kind === 'punct' && prev.value === '<' && prev.start === i - 1) return false; // JSX "</"
  if (prev.kind === 'ident') return REGEX_KEYWORDS.has(prev.value);
  if (prev.kind === 'punct') return !(prev.value === ')' || prev.value === ']' || prev.value === '}');
  return false;
}

// ── Reads ───────────────────────────────────────────────────────────────────────────────────────────

interface Segment {
  readonly name: string;
  readonly token: number;
}

/** A read path from a root identifier: `profile.address.city` → root profile, segments [address, city]. */
interface ReadPath {
  readonly root: string;
  readonly rootToken: number;
  readonly segments: readonly Segment[];
}

const isPunct = (t: Tok | undefined, v: string) => t !== undefined && t.kind === 'punct' && t.value === v;

function chainAt(tokens: readonly Tok[], i: number, consumedStrings: Set<number>): ReadPath {
  const segments: Segment[] = [];
  let j = i + 1;
  for (;;) {
    const t = tokens[j];
    if (isPunct(t, '!') && (isPunct(tokens[j + 1], '.') || isPunct(tokens[j + 1], '?.') || isPunct(tokens[j + 1], '['))) {
      j++;
      continue;
    }
    if (isPunct(t, '.') || isPunct(t, '?.')) {
      const next = tokens[j + 1];
      if (next?.kind === 'ident') {
        segments.push({ name: next.value, token: j + 1 });
        j += 2;
        continue;
      }
      if (t!.value === '?.' && isPunct(next, '[') && tokens[j + 2]?.kind === 'string' && isPunct(tokens[j + 3], ']')) {
        segments.push({ name: tokens[j + 2]!.value, token: j + 2 });
        consumedStrings.add(j + 2);
        j += 4;
        continue;
      }
      break;
    }
    if (isPunct(t, '[') && tokens[j + 1]?.kind === 'string' && isPunct(tokens[j + 2], ']')) {
      segments.push({ name: tokens[j + 1]!.value, token: j + 1 });
      consumedStrings.add(j + 1);
      j += 3;
      continue;
    }
    break;
  }
  return { root: tokens[i]!.value, rootToken: i, segments };
}

interface PatternEntry {
  readonly path: Segment[];
}

/** An object destructuring pattern starting at `{`; returns its key paths and the index after `}`. */
function parsePattern(tokens: readonly Tok[], start: number): { entries: PatternEntry[]; end: number } | null {
  const entries: PatternEntry[] = [];
  let j = start + 1;
  const skipBalanced = (from: number): number => {
    let d = 0;
    for (let k = from; k < tokens.length; k++) {
      const v = tokens[k]!.kind === 'punct' ? tokens[k]!.value : '';
      if (v === '(' || v === '[' || v === '{') d++;
      if (v === ')' || v === ']' || v === '}') {
        if (d === 0) return k;
        d--;
      }
      if (v === ',' && d === 0) return k;
    }
    return tokens.length;
  };
  while (j < tokens.length) {
    const t = tokens[j]!;
    if (isPunct(t, '}')) return { entries, end: j + 1 };
    if (isPunct(t, ',')) {
      j++;
      continue;
    }
    if (isPunct(t, '...')) {
      j += 2;
      continue;
    }
    if (t.kind !== 'ident' && t.kind !== 'string') return null;
    const key: Segment = { name: t.value, token: j };
    j++;
    if (isPunct(tokens[j], ':')) {
      j++;
      if (isPunct(tokens[j], '{')) {
        const nested = parsePattern(tokens, j);
        if (nested === null) return null;
        for (const e of nested.entries) entries.push({ path: [key, ...e.path] });
        j = nested.end;
      } else {
        entries.push({ path: [key] });
        j = isPunct(tokens[j], '[') ? skipBalanced(j + 1) + 1 : j + 1;
      }
    } else {
      entries.push({ path: [key] });
    }
    if (isPunct(tokens[j], '=')) j = skipBalanced(j + 1);
  }
  return null;
}

const splitField = (field: string) => field.split('.').map((s) => s.replace(/(\[\])+$/, '')).filter((s) => s !== '');

export function findCitations(input: CitationInput): CitationResult {
  const citations: Citation[] = [];
  const uncertainReads: UncertainReadFact[] = [];
  const ids = new Set(input.responseIdentifiers);
  const fields = input.fields.map((field) => ({ field, segments: splitField(field) })).filter((f) => f.segments.length > 0);
  const seen = new Set<string>();

  for (const file of input.files) {
    const lineStarts = [0];
    for (let k = 0; k < file.content.length; k++) if (file.content[k] === '\n') lineStarts.push(k + 1);
    const lineOf = (pos: number) => {
      let lo = 0;
      let hi = lineStarts.length - 1;
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (lineStarts[mid]! <= pos) lo = mid;
        else hi = mid - 1;
      }
      return lo + 1;
    };
    const lines = file.content.split('\n');
    const ref = (start: number, end: number): EvidenceRef => ({ kind: 'file_lines', path: file.path, sha: input.componentSha, start, end });
    const { tokens, regions } = lex(file.content, /\.(tsx|jsx)$/i.test(file.path));
    const consumedTokens = new Set<number>();
    const consumedStrings = new Set<number>();

    const cite = (field: string, receiver: string, a: number, b: number) => {
      const [start, end] = a <= b ? [a, b] : [b, a];
      const key = `c|${file.path}|${field}|${start}|${end}`;
      if (seen.has(key)) return;
      seen.add(key);
      citations.push({
        field,
        receiver,
        path: file.path,
        startLine: start,
        endLine: end,
        componentSha: input.componentSha,
        blobSha: file.blobSha,
        digest: sha256Hex(lines.slice(start - 1, end).join('\n')),
        ref: ref(start, end),
      });
    };
    const uncertain = (field: string, receiver: string | null, line: number) => {
      const key = `u|${file.path}|${field}|${receiver}|${line}`;
      if (seen.has(key)) return;
      seen.add(key);
      uncertainReads.push({ field, receiver, path: file.path, line, ref: ref(line, line) });
    };

    /** Match every field against one read path from a root. */
    const matchPath = (root: string, rootToken: number, path: readonly Segment[]) => {
      for (const { field, segments: f } of fields) {
        const leaf = f[f.length - 1]!;
        for (let j = 0; j < path.length; j++) {
          if (path[j]!.name !== leaf) continue;
          const k = j - f.length + 1;
          const full = k >= 0 && f.every((s, x) => path[k + x]!.name === s);
          consumedTokens.add(path[j]!.token);
          const rootLine = lineOf(tokens[rootToken]!.start);
          const leafLine = lineOf(tokens[path[j]!.token]!.start);
          if (full && k === 0 && ids.has(root)) cite(field, root, rootLine, leafLine);
          else {
            const prefix = full ? path.slice(0, k) : path.slice(0, j);
            uncertain(field, [root, ...prefix.map((s) => s.name)].join('.'), leafLine);
          }
        }
      }
    };

    // Destructuring: const|let|var { … } = <chain>
    for (let i = 0; i < tokens.length; i++) {
      const t = tokens[i]!;
      if (t.kind !== 'ident' || !['const', 'let', 'var'].includes(t.value) || !isPunct(tokens[i + 1], '{')) continue;
      const pattern = parsePattern(tokens, i + 1);
      if (pattern === null || !isPunct(tokens[pattern.end], '=')) continue;
      // Skip a leading `await` and parentheses: `= await profile`, `= (profile)`.
      let at = pattern.end + 1;
      while (isPunct(tokens[at], '(') || (tokens[at]?.kind === 'ident' && tokens[at]!.value === 'await')) at++;
      if (tokens[at]?.kind !== 'ident') continue;
      const source = chainAt(tokens, at, consumedStrings);
      for (const entry of pattern.entries) matchPath(source.root, source.rootToken, [...source.segments, ...entry.path]);
      for (const entry of pattern.entries) for (const s of entry.path) consumedTokens.add(s.token);
    }

    // Member chains: <root>(.x | ?.x | ['x'] | !)*
    for (let i = 0; i < tokens.length; i++) {
      const t = tokens[i]!;
      if (t.kind !== 'ident' || consumedTokens.has(i)) continue;
      if (isPunct(tokens[i - 1], '.') || isPunct(tokens[i - 1], '?.')) continue;
      const chain = chainAt(tokens, i, consumedStrings);
      if (chain.segments.length > 0) matchPath(chain.root, i, chain.segments);
    }

    // Bare identifiers: the field's name used without a receiver.
    for (let i = 0; i < tokens.length; i++) {
      const t = tokens[i]!;
      if (t.kind !== 'ident' || consumedTokens.has(i)) continue;
      for (const { field, segments } of fields) if (segments[segments.length - 1] === t.value) uncertain(field, null, lineOf(t.start));
    }

    // Comments, strings, template text and regex literals.
    for (const region of regions) {
      if (region.token !== null && consumedStrings.has(region.token)) continue;
      for (const { field, segments } of fields) {
        const leaf = segments[segments.length - 1]!;
        const re = new RegExp(`(?<![A-Za-z0-9_$])${escapeRegExp(leaf)}(?![A-Za-z0-9_$])`, 'g');
        for (const m of region.text.matchAll(re)) uncertain(field, null, lineOf(region.start + m.index));
      }
    }
  }

  for (const file of input.files) {
    const { tokens } = lex(file.content, /\.(tsx|jsx)$/i.test(file.path));
    const lines = file.content.split('\n');
    for (const endpoint of input.endpoints ?? []) {
      const wanted = normalizePathTemplate(endpoint.path);
      for (const t of tokens) {
        if (t.kind !== 'string' || !t.value.startsWith('/') || normalizePathTemplate(t.value) !== wanted) continue;
        const line = file.content.slice(0, t.start).split('\n').length;
        // The call's own method, read from the lines around it: another explicit method means a different operation.
        const near = lines.slice(Math.max(0, line - 3), line + 3).join('\n').toLowerCase();
        const others = ['get', 'post', 'put', 'patch', 'delete'].filter((m) => m !== endpoint.method.toLowerCase());
        const explicit = (m: string) => new RegExp(`(\\.${m}\\s*[(<])|(method\\s*:\\s*['"\`]${m}['"\`])`).test(near);
        if (others.some(explicit) && !explicit(endpoint.method.toLowerCase())) continue;
        const key = `e|${file.path}|${endpoint.method}|${line}`;
        if (seen.has(key)) continue;
        seen.add(key);
        citations.push({
          field: `${endpoint.method} ${endpoint.path}`,
          receiver: endpoint.method,
          path: file.path,
          startLine: line,
          endLine: line,
          componentSha: input.componentSha,
          blobSha: file.blobSha,
          digest: sha256Hex(lines[line - 1] ?? ''),
          ref: { kind: 'file_lines', path: file.path, sha: input.componentSha, start: line, end: line },
        });
      }
    }
  }

  const order = (a: { path: string }, b: { path: string }, la: number, lb: number) => (a.path < b.path ? -1 : a.path > b.path ? 1 : la - lb);
  citations.sort((a, b) => order(a, b, a.startLine, b.startLine));
  uncertainReads.sort((a, b) => order(a, b, a.line, b.line));
  return { citations, uncertainReads };
}

/** The excerpt sent with a citation: its lines plus `contextLines` on each side (rules.json). */
export function excerptRange(citation: { readonly startLine: number; readonly endLine: number }, totalLines: number, contextLines: number): { start: number; end: number } {
  return { start: Math.max(1, citation.startLine - contextLines), end: Math.min(totalLines, citation.endLine + contextLines) };
}
