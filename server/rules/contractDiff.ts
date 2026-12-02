// Patch-derived contract diff (design §6; OVC7, R2-2, R2-5, V10, V-20, OV4-5, K-4). Pure: no I/O.
//
// The contract at base is the contract at the PR's head.sha with the PR's own patch for it
// reverse-applied (jsdiff reversePatch + applyPatch). GitHub's base.sha and the current target branch
// are never used. A missing, truncated or non-applying patch, an external $ref, or a patch that touches
// the contract while the parsed documents are equal gives "Impact uncertain": nothing silently becomes
// "no change". The spike behind these choices is docs/experiments/wp2-spike.md.
import SwaggerParser from '@apidevtools/swagger-parser';
import { applyPatch, parsePatch, reversePatch } from 'diff';
import { CORE_SCHEMA, load } from 'js-yaml';
import { HTTP_METHODS, type ChangeKind, type HttpMethod, type ImpactUncertainReason } from '#shared/enums.ts';
import { label, type LabelRef } from '#shared/vocabulary.ts';
import { findExternalRefs } from './externalRefs.ts';
import { digestOf, normalizePathTemplate, patchChangedLines } from './text.ts';

/** The PR files entry for the configured contract path (GitHub's PR files API). */
export interface ContractFileEntry {
  readonly status: 'added' | 'modified' | 'removed' | 'renamed';
  readonly additions: number;
  readonly deletions: number;
  /** GitHub's bare `@@` hunks; null when GitHub omits it (K-4). */
  readonly patch: string | null;
}

export type ContractUncertainReason = Extract<
  ImpactUncertainReason,
  'patch_missing' | 'patch_truncated' | 'patch_not_applicable' | 'patch_diff_disagree' | 'external_ref' | 'contract_unparsable'
>;

export const CONTRACT_UNCERTAIN_REASONS: readonly ContractUncertainReason[] = [
  'patch_missing',
  'patch_truncated',
  'patch_not_applicable',
  'patch_diff_disagree',
  'external_ref',
  'contract_unparsable',
];

export type BaseReconstruction =
  | { readonly ok: true; readonly baseText: string; readonly changedLines: readonly string[] }
  | { readonly ok: false; readonly reason: 'patch_missing' | 'patch_truncated' | 'patch_not_applicable' };

/**
 * The contract at base. The patch counts as complete only if its added and removed lines equal the
 * file entry's additions and deletions (OV4-5): a patch missing whole hunks still applies (spike). The
 * result must also re-apply forward to exactly the head text.
 */
export function reconstructBase(headText: string, file: ContractFileEntry): BaseReconstruction {
  if (file.patch === null) return { ok: false, reason: 'patch_missing' };
  const changedLines = patchChangedLines(file.patch);
  const added = changedLines.filter((l) => l.startsWith('+')).length;
  if (added !== file.additions || changedLines.length - added !== file.deletions) return { ok: false, reason: 'patch_truncated' };
  if (!/^@@ /m.test(file.patch)) return { ok: true, baseText: headText, changedLines: [] };
  let parsed;
  try {
    parsed = parsePatch(file.patch);
  } catch {
    return { ok: false, reason: 'patch_not_applicable' };
  }
  const [only] = parsed;
  if (parsed.length !== 1 || only === undefined) return { ok: false, reason: 'patch_not_applicable' };
  const baseText = applyPatch(headText, reversePatch(only));
  if (baseText === false || applyPatch(baseText, only) !== headText) return { ok: false, reason: 'patch_not_applicable' };
  return { ok: true, baseText, changedLines };
}

export type ContractDocument = Readonly<Record<string, unknown>>;

export type ParsedContract =
  | { readonly ok: true; readonly doc: ContractDocument | null }
  | { readonly ok: false; readonly reason: 'external_ref' | 'contract_unparsable'; readonly externalRefs: readonly string[] };

/** File and URL readers handed to the ref parser. Production readers throw; tests may count calls (INV-30). */
export interface ContractReaders {
  file(url: string): never;
  http(url: string): never;
}

const NO_READS: ContractReaders = {
  file: (url) => {
    throw new Error(`contract parsing never reads files (INV-30): ${url}`);
  },
  http: (url) => {
    throw new Error(`contract parsing never reads URLs (INV-30): ${url}`);
  },
};

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * Parse contract text: js-yaml (core schema, so no Date objects) into an object, never a path, then
 * swagger-parser's dereference with external resolution off and throwing readers, then the
 * external-$ref walk (design §6, R2-5, V-20). An empty or missing file is `doc: null`.
 */
export async function parseContract(text: string | null, readers: ContractReaders = NO_READS): Promise<ParsedContract> {
  if (text === null || text.trim() === '') return { ok: true, doc: null };
  const unparsable = { ok: false, reason: 'contract_unparsable', externalRefs: [] } as const;
  let raw: unknown;
  try {
    raw = load(text, { schema: CORE_SCHEMA });
  } catch {
    return unparsable;
  }
  if (!isRecord(raw)) return unparsable;
  // Guard first: the parser never even sees a document with an external $ref.
  const rawExternal = findExternalRefs(raw);
  if (rawExternal.length > 0) return { ok: false, reason: 'external_ref', externalRefs: rawExternal };
  let doc: unknown;
  try {
    doc = await SwaggerParser.dereference(raw as never, {
      resolve: { external: false, file: { read: (f) => readers.file(f.url) }, http: { read: (f) => readers.http(f.url) } },
    });
  } catch {
    return unparsable;
  }
  if (!isRecord(doc)) return unparsable;
  const external = findExternalRefs(doc);
  if (external.length > 0) return { ok: false, reason: 'external_ref', externalRefs: external };
  return { ok: true, doc };
}

export interface ContractDiffInput {
  /** The configured contract file at the PR's head.sha; null when it doesn't exist there. */
  readonly headText: string | null;
  /** The PR's files entry for the contract path; null when the PR doesn't touch the contract. */
  readonly file: ContractFileEntry | null;
}

export type ContractDiff =
  | { readonly status: 'untouched' }
  | { readonly status: 'uncertain'; readonly reason: ContractUncertainReason; readonly externalRefs: readonly string[] }
  | { readonly status: 'diffed'; readonly base: ContractDocument | null; readonly head: ContractDocument | null; readonly changedLines: readonly string[] };

export async function contractDiff(input: ContractDiffInput, readers: ContractReaders = NO_READS): Promise<ContractDiff> {
  if (input.file === null) return { status: 'untouched' };
  const rebuilt = reconstructBase(input.headText ?? '', input.file);
  if (!rebuilt.ok) return { status: 'uncertain', reason: rebuilt.reason, externalRefs: [] };
  const head = await parseContract(input.headText, readers);
  if (!head.ok) return { status: 'uncertain', reason: head.reason, externalRefs: head.externalRefs };
  const base = await parseContract(rebuilt.baseText, readers);
  if (!base.ok) return { status: 'uncertain', reason: base.reason, externalRefs: base.externalRefs };
  if (rebuilt.changedLines.length > 0 && deepEqual(base.doc, head.doc)) {
    return { status: 'uncertain', reason: 'patch_diff_disagree', externalRefs: [] };
  }
  return { status: 'diffed', base: base.doc, head: head.doc, changedLines: rebuilt.changedLines };
}

/** Structural equality that tolerates the object cycles a dereferenced circular $ref creates. */
function deepEqual(a: unknown, b: unknown, seen = new Map<object, Set<object>>()): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const pairs = seen.get(a) ?? new Set<object>();
  if (pairs.has(b)) return true;
  pairs.add(b);
  seen.set(a, pairs);
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  return ka.every((k) => Object.hasOwn(b, k) && deepEqual((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], seen));
}

// ── Operation diff ──────────────────────────────────────────────────────────────────────────────────

export interface OperationRef {
  readonly method: HttpMethod;
  readonly pathTemplate: string;
}

export interface FieldChange {
  readonly kind: ChangeKind;
  readonly old: string | null;
  readonly new: string | null;
  /** "removed X, added Y (possible rename)": the contract alone never proves a rename (design §6). */
  readonly possibleRename: boolean;
}

export type OperationDiff =
  | { readonly operation: OperationRef; readonly status: 'untouched' }
  | { readonly operation: OperationRef; readonly status: 'uncertain'; readonly reason: ContractUncertainReason }
  | { readonly operation: OperationRef; readonly status: 'diffed'; readonly changes: readonly FieldChange[]; readonly otherChanges: readonly string[] };

interface FoundOperation {
  readonly method: HttpMethod;
  readonly path: string;
  readonly node: Record<string, unknown>;
  readonly operationId: string | null;
}

function operationsOf(doc: ContractDocument | null): FoundOperation[] {
  const paths = doc?.paths;
  if (!isRecord(paths)) return [];
  const found: FoundOperation[] = [];
  for (const [path, item] of Object.entries(paths)) {
    if (!isRecord(item)) continue;
    for (const method of HTTP_METHODS) {
      const node = item[method.toLowerCase()];
      if (isRecord(node)) found.push({ method, path, node, operationId: typeof node.operationId === 'string' ? node.operationId : null });
    }
  }
  return found;
}

const sameOperation = (a: { method: string; path: string }, op: OperationRef) =>
  a.method === op.method && normalizePathTemplate(a.path) === normalizePathTemplate(op.pathTemplate);

interface FieldInfo {
  readonly segments: readonly string[];
  readonly type: string;
  readonly required: boolean;
}

/** `items[].id` style keys: '[]' marks array items. */
const fieldKey = (segments: readonly string[]) => segments.reduce((acc, s) => (s === '[]' ? `${acc}[]` : acc === '' ? s : `${acc}.${s}`), '');

/** The nearest enclosing property of a field ('' at the top level). */
const parentKey = (segments: readonly string[]) => {
  const parent = segments.slice(0, -1);
  while (parent[parent.length - 1] === '[]') parent.pop();
  return fieldKey(parent);
};

function schemaType(schema: Record<string, unknown>): string {
  const type = Array.isArray(schema.type) ? schema.type.join('|') : typeof schema.type === 'string' ? schema.type : isRecord(schema.properties) ? 'object' : schema.items ? 'array' : '';
  return typeof schema.format === 'string' ? `${type}:${schema.format}` : type;
}

/** The response fields of an operation's success (2xx) JSON responses, OpenAPI 3 or Swagger 2. */
function responseFields(op: FoundOperation): Map<string, FieldInfo> {
  const fields = new Map<string, FieldInfo>();
  const responses = isRecord(op.node.responses) ? op.node.responses : {};
  for (const [code, response] of Object.entries(responses)) {
    if (!/^2([0-9]{2}|XX)$/i.test(code) || !isRecord(response)) continue;
    const schemas: unknown[] = [response.schema];
    if (isRecord(response.content)) {
      for (const [media, body] of Object.entries(response.content)) {
        if ((media.includes('json') || media === '*/*') && isRecord(body)) schemas.push(body.schema);
      }
    }
    for (const schema of schemas) walkSchema(schema, [], fields, new Set());
  }
  return fields;
}

function walkSchema(schema: unknown, prefix: readonly string[], out: Map<string, FieldInfo>, ancestors: Set<object>): void {
  if (!isRecord(schema) || ancestors.has(schema)) return;
  ancestors.add(schema);
  for (const key of ['allOf', 'oneOf', 'anyOf']) {
    const subs = schema[key];
    if (Array.isArray(subs)) for (const sub of subs) walkSchema(sub, prefix, out, ancestors);
  }
  if (schema.items !== undefined) walkSchema(schema.items, [...prefix, '[]'], out, ancestors);
  if (isRecord(schema.properties)) {
    const required = Array.isArray(schema.required) ? schema.required : [];
    for (const [name, prop] of Object.entries(schema.properties)) {
      const segments = [...prefix, name];
      const key = fieldKey(segments);
      const info = { segments, type: isRecord(prop) ? schemaType(prop) : '', required: required.includes(name) };
      const existing = out.get(key);
      out.set(key, existing ? { ...existing, required: existing.required || info.required } : info);
      walkSchema(prop, segments, out, ancestors);
    }
  }
  ancestors.delete(schema);
}

function fieldChanges(base: Map<string, FieldInfo>, head: Map<string, FieldInfo>): { changes: FieldChange[]; otherChanges: string[] } {
  const topMost = (from: Map<string, FieldInfo>, other: Map<string, FieldInfo>) =>
    [...from.entries()].filter(([key, info]) => !other.has(key) && !(from.has(parentKey(info.segments)) && !other.has(parentKey(info.segments))));
  const removed = topMost(base, head);
  const added = topMost(head, base);
  const byParent = (list: Array<[string, FieldInfo]>) => {
    const groups = new Map<string, string[]>();
    for (const [key, info] of list) groups.set(parentKey(info.segments), [...(groups.get(parentKey(info.segments)) ?? []), key]);
    return groups;
  };
  const removedByParent = byParent(removed);
  const addedByParent = byParent(added);
  const changes: FieldChange[] = [];
  const paired = new Set<string>();
  for (const [key, info] of removed) {
    const parent = parentKey(info.segments);
    const additions = addedByParent.get(parent) ?? [];
    if (removedByParent.get(parent)?.length === 1 && additions.length === 1) {
      changes.push({ kind: 'renamed_field', old: key, new: additions[0]!, possibleRename: true });
      paired.add(additions[0]!);
    } else {
      changes.push({ kind: 'removed_field', old: key, new: null, possibleRename: false });
    }
  }
  for (const [key] of added) if (!paired.has(key)) changes.push({ kind: 'added_field', old: null, new: key, possibleRename: false });
  const otherChanges: string[] = [];
  for (const [key, b] of base) {
    const h = head.get(key);
    if (h === undefined) continue;
    // A changed type, or a required field turned optional, can break readers: cited like a removed field.
    // An optional field turned required cannot break a reader of the response, so it stays a note.
    if (b.type !== h.type) changes.push({ kind: 'type_changed', old: key, new: h.type || 'unspecified', possibleRename: false });
    if (b.required && !h.required) changes.push({ kind: 'became_optional', old: key, new: null, possibleRename: false });
    if (!b.required && h.required) otherChanges.push(`${key} became required`);
  }
  return { changes, otherChanges };
}

/** Diff the mapped operation (normalized method and path template) between the two contract sides. */
export function diffOperation(diff: ContractDiff, operation: OperationRef): OperationDiff {
  if (diff.status === 'untouched') return { operation, status: 'untouched' };
  if (diff.status === 'uncertain') return { operation, status: 'uncertain', reason: diff.reason };
  const baseOps = operationsOf(diff.base);
  const headOps = operationsOf(diff.head);
  let before = baseOps.find((o) => sameOperation(o, operation));
  let after = headOps.find((o) => sameOperation(o, operation));
  const counterpart = (from: FoundOperation, among: FoundOperation[]) =>
    from.operationId === null ? undefined : among.find((o) => o.operationId === from.operationId);
  if (before && !after) after = counterpart(before, headOps);
  else if (after && !before) before = counterpart(after, baseOps);

  if (!before && !after) return { operation, status: 'diffed', changes: [], otherChanges: [] };
  if (before && !after) {
    // The operation is gone and no operation with its operationId replaces it.
    return { operation, status: 'diffed', changes: [{ kind: 'path_changed', old: before.path, new: null, possibleRename: false }], otherChanges: [] };
  }
  if (!before && after) {
    // A new operation: every response field is new to its readers (additive).
    const { changes } = fieldChanges(new Map(), responseFields(after));
    return { operation, status: 'diffed', changes, otherChanges: [] };
  }
  const b = before!;
  const a = after!;
  const changes: FieldChange[] = [];
  if (normalizePathTemplate(b.path) !== normalizePathTemplate(a.path)) changes.push({ kind: 'path_changed', old: b.path, new: a.path, possibleRename: false });
  if (b.method !== a.method) changes.push({ kind: 'method_changed', old: b.method, new: a.method, possibleRename: false });
  const fields = fieldChanges(responseFields(b), responseFields(a));
  return { operation, status: 'diffed', changes: [...changes, ...fields.changes], otherChanges: fields.otherChanges };
}

export function operationChanged(diff: OperationDiff): boolean {
  return diff.status === 'diffed' && (diff.changes.length > 0 || diff.otherChanges.length > 0);
}

/** The operations the PR changed in the contract (signal O and the prefilter's endpoints). */
export function changedOperations(diff: ContractDiff): OperationRef[] {
  if (diff.status !== 'diffed') return [];
  const seen = new Set<string>();
  const result: OperationRef[] = [];
  for (const op of [...operationsOf(diff.head), ...operationsOf(diff.base)]) {
    const ref = { method: op.method, pathTemplate: op.path };
    const key = `${op.method} ${normalizePathTemplate(op.path)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (operationChanged(diffOperation(diff, ref))) result.push(ref);
  }
  return result;
}

const leafName = (field: string) => (field.split('.').pop() ?? field).replace(/(\[\])+$/, '');

/** Field names the PR changed anywhere in the contract (old and new), for field_overlap, O and the prefilter. */
export function changedIdentifiers(diff: ContractDiff): string[] {
  const ids = new Set<string>();
  for (const op of changedOperations(diff)) {
    const result = diffOperation(diff, op);
    if (result.status !== 'diffed') continue;
    for (const c of result.changes) {
      if (c.kind === 'path_changed' || c.kind === 'method_changed') continue;
      for (const f of [c.old, c.new]) if (f !== null && leafName(f) !== '') ids.add(leafName(f));
    }
  }
  return [...ids];
}

/** Fact-key part (design §6, D14): the mapped operations' change sets. Order of operations doesn't matter. */
export function contractDiffDigest(operations: readonly OperationDiff[]): string {
  const parts = operations
    .map((o) => ({
      op: `${o.operation.method} ${normalizePathTemplate(o.operation.pathTemplate)}`,
      status: o.status,
      reason: o.status === 'uncertain' ? o.reason : null,
      changes: o.status === 'diffed' ? o.changes.map((c) => [c.kind, c.old, c.new, c.possibleRename]) : [],
      other: o.status === 'diffed' ? [...o.otherChanges].sort() : [],
    }))
    .sort((x, y) => (x.op < y.op ? -1 : x.op > y.op ? 1 : 0));
  return digestOf('caac-contract-diff/1', parts);
}

/** Fact-key part (design §6, D14): the changed lines of the contract hunks the rules used, without positions. */
export function hunkDigest(diff: ContractDiff): string {
  return digestOf('caac-hunks/1', diff.status === 'diffed' ? diff.changedLines : []);
}

/** Fields whose readers a change can break, to cite in the component (design §6 citations). */
const FIELD_KINDS: ReadonlySet<ChangeKind> = new Set(['removed_field', 'renamed_field', 'type_changed', 'became_optional']);

/** Endpoint calls a removed or moved operation (path_changed) or a changed method can break, to cite in the component. */
export interface CitableEndpoint {
  readonly method: HttpMethod;
  readonly path: string;
}
export function citableEndpoints(operations: readonly OperationDiff[]): CitableEndpoint[] {
  const out = new Map<string, CitableEndpoint>();
  for (const op of operations) {
    if (op.status !== 'diffed') continue;
    for (const c of op.changes) {
      if (c.kind === 'path_changed' && c.old !== null) out.set(`${op.operation.method} ${c.old}`, { method: op.operation.method, path: c.old });
      if (c.kind === 'method_changed' && c.old !== null && (HTTP_METHODS as readonly string[]).includes(c.old)) {
        out.set(`${c.old} ${op.operation.pathTemplate}`, { method: c.old as HttpMethod, path: op.operation.pathTemplate });
      }
    }
  }
  return [...out.values()];
}

export function citableFields(changes: readonly FieldChange[]): string[] {
  const fields = changes.filter((c) => FIELD_KINDS.has(c.kind) && c.old !== null).map((c) => c.old!);
  return [...new Set(fields)];
}

export function changeLabel(change: FieldChange): LabelRef {
  const old = change.old ?? '';
  const next = change.new ?? '';
  switch (change.kind) {
    case 'renamed_field':
      return change.possibleRename ? label('change.possible_rename', { old, new: next }) : label('change.renamed_field', { old, new: next });
    case 'removed_field':
      return label('change.removed_field', { old });
    case 'added_field':
      return label('change.added_field', { new: next });
    case 'path_changed':
      // An operation removed with no successor reads "removed <path>".
      return change.new === null ? label('change.removed_field', { old }) : label('change.path_changed', { old, new: next });
    case 'method_changed':
      return label('change.method_changed', { old, new: next });
    case 'type_changed':
      return label('change.type_changed', { old, new: next });
    case 'became_optional':
      return label('change.became_optional', { old });
  }
}
