// Mappings (SM-5; plan §11 tests first "Mappings"): a material edit bumps mapping_version and clears
// verification in the same transaction; verify and unverify re-queue nothing (§14.41 command half; V1-B,
// R2-16); removal is soft and undoable; an outdated mapping isn't verified (K-2).
import { describe, expect, it } from 'vitest';
import { mappingItemSchema } from '#shared/dto/mappings.ts';
import { failure, harness, ok } from './harness.ts';



const input = (over: Partial<{ name: string; paths: string[]; identifiers: string[]; taskIds: number[] }> = {}) => ({
  name: over.name ?? 'cmp-a',
  paths: over.paths ?? ['src/cmp-a.ts'],
  endpoints: [{ method: 'GET', pathTemplate: '/things/{id}', responseIdentifiers: over.identifiers ?? ['data'] }],
  taskIds: over.taskIds ?? [101],
});

const comp = (h: ReturnType<typeof harness>) =>
  h.row<{ version: number; mapping_version: number; mapping_status: string; verified_by: string | null; verified_version: number | null; removed_at: string | null; outdated_reason: string | null }>(
    'SELECT * FROM component WHERE id = ?',
    'cmp-a',
  );

function verified(h: ReturnType<typeof harness>) {
  const c = ok(h.human.createMapping(h.ctx('alex'), input()));
  return ok(h.human.verifyMapping(h.ctx('priya'), { componentId: c.componentId, action: 'verify', expectedVersion: c.version }));
}

describe('create', () => {
  it('stores paths, endpoints with response identifiers and task links; starts Not verified at mapping version 1', () => {
    const h = harness();
    const c = ok(h.human.createMapping(h.ctx('alex'), input({ paths: ['src/a.ts', 'src/b.ts'], taskIds: [101, 102] })));
    expect(c.componentId).toBe('cmp-a');
    expect(comp(h)).toMatchObject({ mapping_version: 1, mapping_status: 'not_verified', version: 1 });
    expect(h.rows('SELECT path FROM component_path ORDER BY path').map((r) => r.path)).toEqual(['src/a.ts', 'src/b.ts']);
    expect(h.rows('SELECT task_id FROM task_component ORDER BY task_id').map((r) => r.task_id)).toEqual([101, 102]);
    expect(JSON.parse(h.row<{ response_identifiers_json: string }>('SELECT response_identifiers_json FROM component_endpoint').response_identifiers_json)).toEqual(['data']);
  });

  it('gives a second mapping with the same name a distinct ID', () => {
    const h = harness();
    ok(h.human.createMapping(h.ctx('alex'), input()));
    expect(ok(h.human.createMapping(h.ctx('alex'), input())).componentId).not.toBe('cmp-a');
  });
});

describe('material edits (V1-B, R2-16)', () => {
  it.each([
    ['a path', { paths: ['src/other.ts'] }],
    ['a response identifier', { identifiers: ['payload'] }],
  ])('changing %s bumps mapping_version and clears verification in one transaction', (_what, change) => {
    const h = harness();
    const v = verified(h);
    ok(h.human.updateMapping(h.ctx('alex'), { componentId: 'cmp-a', expectedVersion: v.version, ...input(change) }));
    expect(comp(h)).toMatchObject({ mapping_version: 2, mapping_status: 'not_verified', verified_by: null, verified_version: null });
  });

  it('a rename or a task-link change is not material: mapping_version and verification stay', () => {
    const h = harness();
    const v = verified(h);
    ok(h.human.updateMapping(h.ctx('alex'), { componentId: 'cmp-a', expectedVersion: v.version, ...input({ name: 'Renamed', taskIds: [101, 103] }) }));
    expect(comp(h)).toMatchObject({ mapping_version: 1, mapping_status: 'verified', verified_version: 1 });
  });

  it('a material edit clears the outdated mark (K-2: an outdated mapping is fixed by editing it)', () => {
    const h = harness();
    const c = ok(h.human.createMapping(h.ctx('alex'), input()));
    h.observePr(7, 'pr7');
    ok(h.submit({ taskId: 101, mappingsOutdated: [{ componentId: 'cmp-a', reason: 'path missing at head' }] }));
    const outdated = comp(h);
    expect(outdated.outdated_reason).toBe('path missing at head');
    ok(h.human.updateMapping(h.ctx('alex'), { componentId: c.componentId, expectedVersion: outdated.version, ...input({ paths: ['src/moved.ts'] }) }));
    expect(comp(h).outdated_reason).toBeNull();
  });
});

describe('verify and unverify (V1-B: re-queue nothing)', () => {
  it('verify records the verifier and the mapping version, bumps only version, and touches no review item', () => {
    const h = harness();
    h.mapping('cmp-a', [101]);
    h.observeComponent('cmp-a');
    h.observePr(7, 'pr7');
    ok(h.submit({ taskId: 101, assessments: [h.assessment({ prNumber: 7, componentId: 'cmp-a' })] }));
    const itemsBefore = h.rows('SELECT * FROM review_item');
    const c = comp(h);
    const saved = ok(h.human.verifyMapping(h.ctx('priya'), { componentId: 'cmp-a', action: 'verify', expectedVersion: c.version }));
    expect(saved.version).toBe(c.version + 1);
    expect(comp(h)).toMatchObject({ mapping_version: 1, mapping_status: 'verified', verified_by: 'priya', verified_version: 1 });
    ok(h.human.verifyMapping(h.ctx('priya'), { componentId: 'cmp-a', action: 'unverify', expectedVersion: saved.version }));
    expect(comp(h)).toMatchObject({ mapping_version: 1, mapping_status: 'not_verified', verified_by: null });
    expect(h.rows('SELECT * FROM review_item')).toEqual(itemsBefore);
  });

  it('an outdated mapping is not offered Verify, and verifying it is refused', () => {
    const h = harness();
    ok(h.human.createMapping(h.ctx('alex'), input()));
    h.observeComponent('cmp-a');
    ok(h.submit({ taskId: 101, mappingsOutdated: [{ componentId: 'cmp-a', reason: 'path missing at head' }] }));
    const item = h.queries.listMappings('alex', h.clock.now())[0]!;
    expect(item.status).toBe('outdated');
    expect(item.allowedActions.map((a) => a.action)).not.toContain('verify_mapping');
    expect(failure(h.human.verifyMapping(h.ctx('alex'), { componentId: 'cmp-a', action: 'verify', expectedVersion: comp(h).version })).code).toBe('VALIDATION');
  });

  it('verification counts only while verified_version = mapping_version and the mapping is not outdated (K-2)', () => {
    const h = harness();
    verified(h);
    h.observeComponent('cmp-a');
    expect(h.queries.getTaskContext(101).components[0]).toMatchObject({ verified: true, outdated: false });
    ok(h.submit({ taskId: 101, mappingsOutdated: [{ componentId: 'cmp-a', reason: 'path missing at head' }] }));
    expect(h.queries.getTaskContext(101).components[0]).toMatchObject({ verified: false, outdated: true });
  });
});

describe('remove (soft, undoable)', () => {
  it('removal is soft: the row stays, the task context drops it, and undo restores it', () => {
    const h = harness();
    const c = ok(h.human.createMapping(h.ctx('alex'), input()));
    const removed = ok(h.human.removeMapping(h.ctx('alex'), { componentId: c.componentId, expectedVersion: c.version }));
    expect(h.count('component')).toBe(1);
    expect(comp(h).removed_at).not.toBeNull();
    expect(h.queries.getTaskContext(101).components).toEqual([]);
    ok(h.human.undo(h.ctx('alex'), { entityType: 'component', entityId: 'cmp-a', expectedVersion: removed.version }));
    expect(comp(h).removed_at).toBeNull();
    expect(h.queries.getTaskContext(101).components.map((x) => x.id)).toEqual(['cmp-a']);
  });

  it('a removed mapping cannot be edited', () => {
    const h = harness();
    const c = ok(h.human.createMapping(h.ctx('alex'), input()));
    const removed = ok(h.human.removeMapping(h.ctx('alex'), { componentId: c.componentId, expectedVersion: c.version }));
    expect(failure(h.human.updateMapping(h.ctx('alex'), { componentId: 'cmp-a', expectedVersion: removed.version, ...input() })).code).toBe('VALIDATION');
  });
});

describe('the mapping DTO', () => {
  it('validates against MappingItem, with allowedActions, evidenceState and epoch', () => {
    const h = harness();
    verified(h);
    h.observeComponent('cmp-a');
    const items = h.queries.listMappings('alex', h.clock.now());
    expect(items).toHaveLength(1);
    const item = mappingItemSchema.parse(items[0]);
    expect(item).toMatchObject({ id: 'cmp-a', status: 'verified', mappingVersion: 1, taskIds: [101], evidenceState: 'available', epoch: 0 });
    expect(item.verified?.by.personaId).toBe('priya');
    expect(item.allowedActions.map((a) => a.action)).toEqual(['edit_mapping', 'unverify_mapping', 'remove_mapping']);
  });

  it('the component-set digest changes when a component is linked to or unlinked from the task', () => {
    const h = harness();
    const a = ok(h.human.createMapping(h.ctx('alex'), input()));
    const d1 = h.queries.getTaskContext(101).componentSetDigest;
    ok(h.human.updateMapping(h.ctx('alex'), { componentId: a.componentId, expectedVersion: a.version, ...input({ taskIds: [102] }) }));
    const d2 = h.queries.getTaskContext(101).componentSetDigest;
    expect(d2).not.toBe(d1);
  });
});
