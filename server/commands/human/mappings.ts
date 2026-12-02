// Mappings (SM-5; FR-DM-01…07; R2-16, V1-B, UD-21, K-2). Mapping actions are not resolving actions, so
// availability never blocks them (V-25); allowedActions still decides what each state offers.
import { deriveMapping } from '../../store/itemState.ts';
import { checkVersion, fail, requireAction, type Tx } from '../core.ts';
import { mappingSnapshot, writeMapping } from '../entities.ts';

export interface MappingFields {
  readonly name: string;
  readonly paths: readonly string[];
  readonly endpoints: ReadonlyArray<{ readonly method: string; readonly pathTemplate: string; readonly responseIdentifiers: readonly string[] }>;
  readonly taskIds: readonly number[];
}

function validate(input: MappingFields): void {
  if (input.name.trim() === '') fail('VALIDATION', 'A mapping needs a name.');
  if (input.paths.length === 0 || input.endpoints.length === 0) fail('VALIDATION', 'A mapping needs at least one path and one endpoint.');
  const keys = input.endpoints.map((e) => `${e.method} ${e.pathTemplate}`);
  if (new Set(keys).size !== keys.length) fail('VALIDATION', 'Each endpoint (method and path) may appear once.');
  if (input.endpoints.some((e) => e.responseIdentifiers.length === 0)) fail('VALIDATION', 'Each endpoint needs a response identifier.');
}

/** A component ID from the name: a lowercase slug, made unique with a numeric suffix. */
function newComponentId(tx: Tx, name: string): string {
  const base = name.toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^[-_]+|-+$/g, '').slice(0, 56) || 'component';
  let id = base;
  for (let n = 2; tx.read.getComponent(id) !== null; n++) id = `${base}-${n}`;
  return id;
}

export function createMapping(tx: Tx, input: MappingFields): { version: number; componentId: string } {
  validate(input);
  const id = newComponentId(tx, input.name);
  tx.write.insertComponent({ id, name: input.name, mappingVersion: 1, at: tx.now });
  tx.write.replacePaths(id, [...new Set(input.paths)]);
  tx.write.replaceEndpoints(id, input.endpoints);
  tx.write.replaceTaskLinks(id, [...new Set(input.taskIds)]);
  const row = tx.read.getComponent(id)!;
  tx.audit('component', id, 'create', null, mappingSnapshot(tx.read, row));
  return { version: row.version, componentId: id };
}

function load(tx: Tx, componentId: string, expectedVersion: number) {
  const row = tx.read.getComponent(componentId) ?? fail('NOT_FOUND', `No mapping ${componentId}.`);
  checkVersion(tx, 'component', row.id, row.version, expectedVersion, mappingSnapshot(tx.read, row));
  return { row, state: deriveMapping(tx.derive, row) };
}

export function updateMapping(tx: Tx, input: MappingFields & { componentId: string; expectedVersion: number }): { version: number } {
  const { row, state } = load(tx, input.componentId, input.expectedVersion);
  requireAction(state.allowedActions(tx.actor), 'edit_mapping');
  validate(input);
  const before = mappingSnapshot(tx.read, row);
  const version = writeMapping(tx, row, input);
  tx.audit('component', row.id, 'update', before, mappingSnapshot(tx.read, tx.read.getComponent(row.id)!));
  return { version };
}

export function verifyMapping(tx: Tx, input: { componentId: string; action: 'verify' | 'unverify'; expectedVersion: number }): { version: number } {
  const { row, state } = load(tx, input.componentId, input.expectedVersion);
  requireAction(state.allowedActions(tx.actor), input.action === 'verify' ? 'verify_mapping' : 'unverify_mapping');
  const before = mappingSnapshot(tx.read, row);
  // Verifying bumps only `version`: mapping_version (in the fact key and run CAS) stays, so nothing re-queues (V1-B).
  const version = tx.write.updateComponent(
    row.id,
    input.action === 'verify'
      ? { mapping_status: 'verified', verified_by: tx.actor, verified_at: tx.now, verified_version: row.mappingVersion, updated_at: tx.now }
      : { mapping_status: 'not_verified', verified_by: null, verified_at: null, verified_version: null, updated_at: tx.now },
  );
  tx.audit('component', row.id, input.action, before, mappingSnapshot(tx.read, tx.read.getComponent(row.id)!));
  return { version };
}

export function removeMapping(tx: Tx, input: { componentId: string; expectedVersion: number }): { version: number } {
  const { row, state } = load(tx, input.componentId, input.expectedVersion);
  requireAction(state.allowedActions(tx.actor), 'remove_mapping');
  const before = mappingSnapshot(tx.read, row);
  const version = tx.write.updateComponent(row.id, { removed_at: tx.now, updated_at: tx.now });
  tx.audit('component', row.id, 'remove', before, { ...before, removedAt: tx.now });
  return { version };
}
