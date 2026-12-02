// Design §6 contract diff: base = the contract at head with the PR's own patch reverse-applied
// (§14.21, R2-2, V10), completeness and missing patches (§14.50, K-4, OV4-5), external refs (§14.31,
// R2-5, V-20) and E-2 on the runbook's contract edits. The Git fixture is built at test time.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { formatLabel } from '#shared/vocabulary.ts';
import {
  changeLabel,
  changedIdentifiers,
  changedOperations,
  citableEndpoints,
  citableFields,
  contractDiff,
  contractDiffDigest,
  diffOperation,
  hunkDigest,
  parseContract,
  reconstructBase,
  type ContractDiff,
  type ContractReaders,
  type OperationRef,
} from '../../../server/rules/contractDiff.ts';
import { findExternalRefs } from '../../../server/rules/externalRefs.ts';
import { prStateLabel } from '../../../server/rules/prLabels.ts';
import { classify } from '../../../server/rules/classification.ts';
import { GitFixture } from './helpers/git-fixture.ts';
import { BASE_CONTRACT, CONTRACT_PATH, GET_PREFS, GET_USER, prA, prB, prC } from './helpers/scenario.ts';

const changesOf = (diff: ContractDiff, op: OperationRef = GET_USER) => {
  const result = diffOperation(diff, op);
  if (result.status !== 'diffed') throw new Error(`expected a diff, got ${result.status}`);
  return result.changes;
};

const RENAME = [{ kind: 'renamed_field', old: 'user_name', new: 'display_name', possibleRename: true }];

describe('§14.21: the contract base is the PR’s own patch reverse-applied to the contract at head', () => {
  let repo: GitFixture;
  let forkPoint: string;
  let head: string;
  let entry: ReturnType<GitFixture['fileEntry']>;

  beforeAll(() => {
    repo = GitFixture.init();
    repo.write(CONTRACT_PATH, BASE_CONTRACT);
    repo.write('README.md', 'demo\n');
    forkPoint = repo.commitAll('initial');
    repo.git('switch', '-q', '-c', 'rename-display-name');
    repo.write(CONTRACT_PATH, prA(BASE_CONTRACT));
    head = repo.commitAll('rename user_name');
    entry = repo.fileEntry(forkPoint, head, CONTRACT_PATH);
    // The base branch moves on after the fork: a field added to the same schema, far enough from the
    // PR's hunk to merge cleanly. A naive base-branch comparison would attribute it to the PR.
    repo.git('switch', '-q', 'main');
    repo.write(CONTRACT_PATH, BASE_CONTRACT.replace('    NotificationPreferences:\n', '    Unused:\n      type: object\n    NotificationPreferences:\n').replace('        avatar_url:\n          type: string\n', '        avatar_url:\n          type: string\n        bio:\n          type: string\n'));
    repo.commitAll('main: add bio');
  });
  afterAll(() => repo.cleanup());

  it('finds the PR’s change while the PR is open', async () => {
    const diff = await contractDiff({ headText: repo.show(head, CONTRACT_PATH), file: entry });
    expect(changesOf(diff)).toEqual(RENAME);
  });

  it('reconstructs exactly the fork-point contract', () => {
    const base = reconstructBase(repo.show(head, CONTRACT_PATH), entry);
    expect(base).toMatchObject({ ok: true, baseText: repo.show(forkPoint, CONTRACT_PATH) });
  });

  it('does not attribute a base-branch edit after the fork to the PR', async () => {
    const diff = await contractDiff({ headText: repo.show(head, CONTRACT_PATH), file: entry });
    const fields = changesOf(diff).flatMap((c) => [c.old, c.new]);
    expect(fields).not.toContain('bio');
  });

  it.each(['merge', 'squash', 'rebase'] as const)('finds the same change after a %s merge', async (kind) => {
    const branch = `${kind}-target`;
    repo.git('switch', '-q', '-c', branch, 'main');
    if (kind === 'merge') repo.git('merge', '-q', '--no-ff', '--no-edit', head);
    if (kind === 'squash') {
      repo.git('merge', '-q', '--squash', head);
      repo.git('commit', '-q', '-m', 'squash');
    }
    if (kind === 'rebase') {
      repo.git('switch', '-q', '-c', `${kind}-copy`, head);
      repo.git('rebase', '-q', branch);
      const rebasedTip = repo.rev('HEAD');
      repo.git('switch', '-q', branch);
      repo.git('merge', '-q', '--ff-only', rebasedTip);
    }
    if (kind === 'merge') {
      // Why the design avoids merge bases: after an ordinary merge, merge-base = head and the
      // three-dot diff is empty.
      expect(repo.git('merge-base', branch, head).trim()).toBe(head);
      expect(repo.git('diff', `${branch}...${head}`, '--', CONTRACT_PATH)).toBe('');
    }
    // GitHub keeps head.sha = the branch tip and the PR's own patch; both are what contractDiff uses.
    const diff = await contractDiff({ headText: repo.show(head, CONTRACT_PATH), file: entry });
    expect(changesOf(diff)).toEqual(RENAME);
    repo.git('switch', '-q', 'main');
  });

  it('a release-branch merge isn’t "Affects main"', () => {
    repo.git('switch', '-q', '-c', 'release/1.x', forkPoint);
    repo.git('merge', '-q', '--no-ff', '--no-edit', head);
    expect(repo.git('branch', '--contains', head, '--list', 'main').trim()).toBe('');
    const label = prStateLabel({ prState: 'merged', baseRef: 'release/1.x', defaultBranch: 'main' });
    expect(label).toBe('merged_not_main');
    expect(classify({ changedElements: [{ kind: 'renamed_field' }], citationCount: 1, uncertainReasons: [] }, label)).toEqual({
      classification: 'potentially_breaking',
      certainty: 'cited',
    });
    repo.git('switch', '-q', 'main');
  });

  it('a head change during retrieval gives a consistent result, never a mixed diff', async () => {
    repo.git('switch', '-q', 'rename-display-name');
    repo.write(CONTRACT_PATH, prA(BASE_CONTRACT).replace('[id, display_name, avatar_url]', '[id, display_name, avatar]').replace('        avatar_url:\n', '        avatar:\n'));
    const head2 = repo.commitAll('rename avatar_url too');
    const entry2 = repo.fileEntry(forkPoint, head2, CONTRACT_PATH);
    repo.git('switch', '-q', 'main');
    // Contract read at the old head, patch listed for the new head (and the reverse).
    const mixed1 = await contractDiff({ headText: repo.show(head, CONTRACT_PATH), file: entry2 });
    const mixed2 = await contractDiff({ headText: repo.show(head2, CONTRACT_PATH), file: entry });
    expect(mixed1).toMatchObject({ status: 'uncertain', reason: 'patch_not_applicable' });
    expect(mixed2).toMatchObject({ status: 'uncertain', reason: 'patch_not_applicable' });
    // A consistent pair gives the full change.
    const consistent = await contractDiff({ headText: repo.show(head2, CONTRACT_PATH), file: entry2 });
    expect(changesOf(consistent).flatMap((c) => [c.old, c.new]).filter((f) => f !== null).sort()).toEqual(['avatar', 'avatar_url', 'display_name', 'user_name']);
  });
});

describe('§14.50: missing, truncated and bare GitHub patches (K-4, OV4-5)', () => {
  let repo: GitFixture;
  beforeAll(() => {
    repo = GitFixture.init();
  });
  afterAll(() => repo.cleanup());

  it('a file entry with no patch gives "Impact uncertain" (patch_missing)', async () => {
    const diff = await contractDiff({ headText: prA(BASE_CONTRACT), file: { status: 'modified', additions: 2, deletions: 2, patch: null } });
    expect(diff).toEqual({ status: 'uncertain', reason: 'patch_missing', externalRefs: [] });
  });

  it('a two-hunk patch missing its last hunk gives "Impact uncertain" (patch_truncated)', async () => {
    repo.write(CONTRACT_PATH, BASE_CONTRACT);
    const base = repo.commitAll('base');
    // Two changes far apart: the title at the top and the rename further down.
    const changed = prA(BASE_CONTRACT).replace('title: Demo API', 'title: Demo API v2');
    repo.write(CONTRACT_PATH, changed);
    const head = repo.commitAll('two hunks');
    const entry = repo.fileEntry(base, head, CONTRACT_PATH);
    expect(entry.patch!.match(/^@@ /gm)).toHaveLength(2);
    const whole = await contractDiff({ headText: changed, file: entry });
    expect(changesOf(whole)).toEqual(RENAME);
    const cut = entry.patch!.slice(0, entry.patch!.lastIndexOf('\n@@'));
    const truncated = await contractDiff({ headText: changed, file: { ...entry, patch: cut } });
    expect(truncated).toMatchObject({ status: 'uncertain', reason: 'patch_truncated' });
  });

  it('a hunk cut in the middle gives "Impact uncertain"', async () => {
    const patch = '@@ -38,7 +38,7 @@ components:\n     UserProfile:\n       type: object\n-      required: [id, user_name, avatar_url]';
    const diff = await contractDiff({ headText: prA(BASE_CONTRACT), file: { status: 'modified', additions: 2, deletions: 2, patch } });
    expect(diff.status).toBe('uncertain');
  });

  it('handles bare @@ hunks and "\\ No newline at end of file"', async () => {
    const noNewline = BASE_CONTRACT.trimEnd();
    repo.write(CONTRACT_PATH, noNewline);
    const base = repo.commitAll('no trailing newline');
    repo.write(CONTRACT_PATH, prC(noNewline));
    const head = repo.commitAll('channels');
    const entry = repo.fileEntry(base, head, CONTRACT_PATH);
    expect(entry.patch!.startsWith('@@ ')).toBe(true);
    expect(entry.patch).not.toMatch(/^(diff --git|index |--- |\+\+\+ )/m);
    expect(entry.patch).toContain('\\ No newline at end of file');
    expect(reconstructBase(prC(noNewline), entry)).toMatchObject({ ok: true, baseText: noNewline });
    const diff = await contractDiff({ headText: prC(noNewline), file: entry });
    expect(changesOf(diff, GET_PREFS)).toEqual([{ kind: 'renamed_field', old: 'email_opt_in', new: 'channels', possibleRename: true }]);
  });

  it('a patch that doesn’t apply gives "Impact uncertain" (patch_not_applicable)', async () => {
    const patch = '@@ -1,3 +1,3 @@\n openapi: 3.0.3\n-info:\n+information:\n   title: Demo API';
    const diff = await contractDiff({ headText: BASE_CONTRACT, file: { status: 'modified', additions: 1, deletions: 1, patch } });
    expect(diff).toMatchObject({ status: 'uncertain', reason: 'patch_not_applicable' });
  });

  it('a patch that touches the contract while the diff is empty gives "Impact uncertain" (patch_diff_disagree)', async () => {
    repo.write(CONTRACT_PATH, BASE_CONTRACT);
    const base = repo.commitAll('reset');
    const commented = BASE_CONTRACT.replace('components:\n', '# shared schemas\ncomponents:\n');
    repo.write(CONTRACT_PATH, commented);
    const head = repo.commitAll('comment only');
    const diff = await contractDiff({ headText: commented, file: repo.fileEntry(base, head, CONTRACT_PATH) });
    expect(diff).toMatchObject({ status: 'uncertain', reason: 'patch_diff_disagree' });
  });

  it('a PR that doesn’t touch the contract file leaves it untouched (PR-F)', async () => {
    const diff = await contractDiff({ headText: BASE_CONTRACT, file: null });
    expect(diff).toEqual({ status: 'untouched' });
    expect(diffOperation(diff, GET_USER)).toEqual({ operation: GET_USER, status: 'untouched' });
  });
});

describe('§14.31: external $refs are never resolved (R2-5, V-20, INV-30)', () => {
  const withLocalRefs = BASE_CONTRACT.replace(
    '        avatar_url:\n          type: string\n',
    '        avatar_url:\n          type: string\n        address:\n          $ref: "#/components/schemas/Address"\n',
  ).replace('    NotificationPreferences:\n', '    Address:\n      type: object\n      properties:\n        city:\n          type: string\n    NotificationPreferences:\n');
  const withExternal = BASE_CONTRACT.replace('$ref: "#/components/schemas/NotificationPreferences"', '$ref: "./schemas/preferences.yaml#/NotificationPreferences"');
  const withRemote = BASE_CONTRACT.replace('$ref: "#/components/schemas/UserProfile"', '$ref: "https://schemas.example.invalid/user.json"');

  const counting = () => {
    const calls = { file: 0, http: 0 };
    const readers: ContractReaders = {
      file: () => {
        calls.file++;
        throw new Error('file read');
      },
      http: () => {
        calls.http++;
        throw new Error('http read');
      },
    };
    return { calls, readers };
  };

  it('a contract with only local fragments resolves, nested refs included', async () => {
    const { calls, readers } = counting();
    const parsed = await parseContract(withLocalRefs, readers);
    expect(parsed.ok).toBe(true);
    expect(calls).toEqual({ file: 0, http: 0 });
  });

  it('diffs a field reached through nested local refs', async () => {
    const head = withLocalRefs.replace('        city:\n', '        town:\n');
    const parsedBase = await parseContract(withLocalRefs);
    const parsedHead = await parseContract(head);
    expect(parsedBase.ok && parsedHead.ok).toBe(true);
    const diff: ContractDiff = { status: 'diffed', base: parsedBase.ok ? parsedBase.doc : null, head: parsedHead.ok ? parsedHead.doc : null, changedLines: ['-        city:', '+        town:'] };
    expect(changesOf(diff)).toEqual([{ kind: 'renamed_field', old: 'address.city', new: 'address.town', possibleRename: true }]);
  });

  it.each([
    ['a relative file', withExternal, './schemas/preferences.yaml#/NotificationPreferences'],
    ['a URL', withRemote, 'https://schemas.example.invalid/user.json'],
  ])('a $ref to %s gives "Impact uncertain" with its reason and zero reads', async (_name, text, ref) => {
    const { calls, readers } = counting();
    expect(await parseContract(text, readers)).toEqual({ ok: false, reason: 'external_ref', externalRefs: [ref] });
    const diff = await contractDiff({ headText: text, file: { status: 'modified', additions: 1, deletions: 1, patch: null } }, readers);
    expect(diff.status).toBe('uncertain');
    expect(calls).toEqual({ file: 0, http: 0 });
  });

  it('an external $ref on either side makes the whole diff uncertain (external_ref)', async () => {
    const repo = GitFixture.init();
    try {
      repo.write(CONTRACT_PATH, BASE_CONTRACT);
      const base = repo.commitAll('base');
      repo.write(CONTRACT_PATH, withExternal);
      const head = repo.commitAll('external');
      const { calls, readers } = counting();
      const diff = await contractDiff({ headText: withExternal, file: repo.fileEntry(base, head, CONTRACT_PATH) }, readers);
      expect(diff).toEqual({ status: 'uncertain', reason: 'external_ref', externalRefs: ['./schemas/preferences.yaml#/NotificationPreferences'] });
      expect(calls).toEqual({ file: 0, http: 0 });
    } finally {
      repo.cleanup();
    }
  });

  it('the walk finds every $ref not starting with #/ and survives cycles', () => {
    const node: Record<string, unknown> = { a: { $ref: '#/components/x' }, b: [{ $ref: 'other.yaml' }, { c: { $ref: '#' } }] };
    node.self = node;
    expect(findExternalRefs(node).sort()).toEqual(['#', 'other.yaml']);
    expect(findExternalRefs(null)).toEqual([]);
  });

  it('a document that isn’t OpenAPI, or a missing local target, is unparsable', async () => {
    expect(await parseContract('foo: bar\n')).toMatchObject({ ok: false, reason: 'contract_unparsable' });
    expect(await parseContract(BASE_CONTRACT.replace('#/components/schemas/UserProfile', '#/components/schemas/Missing'))).toMatchObject({
      ok: false,
      reason: 'contract_unparsable',
    });
    expect(await parseContract('openapi: [unclosed\n')).toMatchObject({ ok: false, reason: 'contract_unparsable' });
    expect(await parseContract(null)).toEqual({ ok: true, doc: null });
  });
});

describe('E-2 on the runbook’s contract edits', () => {
  let repo: GitFixture;
  let base: string;
  const diffFor = async (edit: ((c: string) => string) | null, path = CONTRACT_PATH) => {
    repo.git('switch', '-q', '-c', `pr-${Math.random().toString(36).slice(2)}`, base);
    if (edit) repo.write(CONTRACT_PATH, edit(BASE_CONTRACT));
    else repo.write('backend/src/routes/orders.ts', 'export const total = 2;\n');
    const head = repo.commitAll('pr');
    const touched = repo.git('diff', '--name-only', base, head).split('\n').includes(path);
    const diff = await contractDiff({ headText: repo.show(head, CONTRACT_PATH), file: touched ? repo.fileEntry(base, head, CONTRACT_PATH) : null });
    repo.git('switch', '-q', 'main');
    return diff;
  };

  beforeAll(() => {
    repo = GitFixture.init();
    repo.write(CONTRACT_PATH, BASE_CONTRACT);
    repo.write('backend/src/routes/orders.ts', 'export const total = 1;\n');
    base = repo.commitAll('initial');
  });
  afterAll(() => repo.cleanup());

  it('PR-A: "removed user_name, added display_name (possible rename)"', async () => {
    const diff = await diffFor(prA);
    const changes = changesOf(diff);
    expect(changes).toEqual(RENAME);
    expect(formatLabel(changeLabel(changes[0]!))).toBe('removed user_name, added display_name (possible rename)');
    expect(citableFields(changes)).toEqual(['user_name']);
    expect(changesOf(diff, GET_PREFS)).toEqual([]);
    expect(changedOperations(diff)).toEqual([GET_USER]);
    expect(changedIdentifiers(diff).sort()).toEqual(['display_name', 'user_name']);
  });

  it('PR-B is additive only', async () => {
    const changes = changesOf(await diffFor(prB));
    expect(changes).toEqual([{ kind: 'added_field', old: null, new: 'email_verified', possibleRename: false }]);
    expect(formatLabel(changeLabel(changes[0]!))).toBe('added email_verified');
    expect(citableFields(changes)).toEqual([]);
  });

  it('PR-C replaces email_opt_in with a channels object', async () => {
    const diff = await diffFor(prC);
    expect(changesOf(diff, GET_PREFS)).toEqual([{ kind: 'renamed_field', old: 'email_opt_in', new: 'channels', possibleRename: true }]);
    expect(changesOf(diff, GET_USER)).toEqual([]);
  });

  it('PR-F changes no contract', async () => {
    expect(await diffFor(null)).toEqual({ status: 'untouched' });
  });
});

describe('operation-level changes', () => {
  const parse = async (text: string) => {
    const parsed = await parseContract(text);
    if (!parsed.ok) throw new Error(parsed.reason);
    return parsed.doc;
  };
  const diffed = async (baseText: string, headText: string): Promise<ContractDiff> => ({
    status: 'diffed',
    base: await parse(baseText),
    head: await parse(headText),
    changedLines: ['+x'],
  });

  it('a path change found through the operationId is "path changed"', async () => {
    const diff = await diffed(BASE_CONTRACT, BASE_CONTRACT.replace('  /users/{id}:\n', '  /profiles/{id}:\n'));
    expect(changesOf(diff)).toEqual([{ kind: 'path_changed', old: '/users/{id}', new: '/profiles/{id}', possibleRename: false }]);
  });

  it('a method change found through the operationId is "method changed"', async () => {
    const diff = await diffed(BASE_CONTRACT, BASE_CONTRACT.replace('  /users/{id}:\n    get:\n', '  /users/{id}:\n    post:\n'));
    expect(changesOf(diff)).toEqual([{ kind: 'method_changed', old: 'GET', new: 'POST', possibleRename: false }]);
  });

  it('matches the mapped path as a normalized template ({id}, :id and <id>)', async () => {
    const diff = await diffed(BASE_CONTRACT, prA(BASE_CONTRACT));
    expect(changesOf(diff, { method: 'GET', pathTemplate: '/users/:userId' })).toEqual(RENAME);
    expect(changesOf(diff, { method: 'GET', pathTemplate: '/users/<id>' })).toEqual(RENAME);
  });

  it('a type change is a citable change (owner decision 2026-12-01)', async () => {
    const diff = await diffed(BASE_CONTRACT, BASE_CONTRACT.replace('        avatar_url:\n          type: string', '        avatar_url:\n          type: integer'));
    const op = diffOperation(diff, GET_USER);
    expect(op).toMatchObject({ status: 'diffed', changes: [{ kind: 'type_changed', old: 'avatar_url', new: 'integer' }] });
    expect(citableFields(op.status === 'diffed' ? op.changes : [])).toEqual(['avatar_url']);
  });

  it('a required field turned optional is a citable change; an optional field turned required is only a note', async () => {
    const optional = diffOperation(await diffed(BASE_CONTRACT, BASE_CONTRACT.replace('required: [id, user_name, avatar_url]', 'required: [id, user_name]')), GET_USER);
    expect(optional).toMatchObject({ status: 'diffed', changes: [{ kind: 'became_optional', old: 'avatar_url', new: null }] });
    const required = diffOperation(await diffed(BASE_CONTRACT.replace('required: [id, user_name, avatar_url]', 'required: [id, user_name]'), BASE_CONTRACT), GET_USER);
    expect(required).toMatchObject({ status: 'diffed', changes: [], otherChanges: ['avatar_url became required'] });
  });

  it('citableEndpoints: a removed operation and a changed method name the old call; a field change names none', () => {
    const ops = [
      { operation: GET_USER, status: 'diffed' as const, changes: [{ kind: 'path_changed' as const, old: '/users/{id}', new: null, possibleRename: false }], otherChanges: [] },
      { operation: { method: 'POST' as const, pathTemplate: '/x' }, status: 'diffed' as const, changes: [{ kind: 'method_changed' as const, old: 'POST', new: 'PUT', possibleRename: false }], otherChanges: [] },
      { operation: GET_USER, status: 'diffed' as const, changes: [{ kind: 'removed_field' as const, old: 'a', new: null, possibleRename: false }], otherChanges: [] },
    ];
    expect(citableEndpoints(ops)).toEqual([
      { method: 'GET', path: '/users/{id}' },
      { method: 'POST', path: '/x' },
    ]);
  });

  it('two removals and one addition under one parent are not paired as a rename', async () => {
    const head = BASE_CONTRACT.replace('required: [id, user_name, avatar_url]', 'required: [id]')
      .replace('        user_name:\n          type: string\n        avatar_url:\n          type: string\n', '        handle:\n          type: string\n');
    const changes = changesOf(await diffed(BASE_CONTRACT, head));
    expect(changes).toEqual(
      expect.arrayContaining([
        { kind: 'removed_field', old: 'user_name', new: null, possibleRename: false },
        { kind: 'removed_field', old: 'avatar_url', new: null, possibleRename: false },
        { kind: 'added_field', old: null, new: 'handle', possibleRename: false },
      ]),
    );
    expect(changes).toHaveLength(3);
  });
});

describe('fact-key parts (design §6, D14)', () => {
  const op = (changes: unknown[]) => ({ operation: GET_USER, status: 'diffed' as const, changes: changes as never, otherChanges: [] });

  it('the contract-diff digest is stable and changes with the change set', () => {
    const a = contractDiffDigest([op([{ kind: 'removed_field', old: 'a', new: null, possibleRename: false }])]);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(contractDiffDigest([op([{ kind: 'removed_field', old: 'a', new: null, possibleRename: false }])])).toBe(a);
    expect(contractDiffDigest([op([{ kind: 'removed_field', old: 'b', new: null, possibleRename: false }])])).not.toBe(a);
    expect(contractDiffDigest([{ operation: GET_USER, status: 'uncertain', reason: 'patch_missing' }])).not.toBe(a);
  });

  it('the hunk digest covers the changed lines, not the hunk positions', () => {
    const diff = (lines: string[]): ContractDiff => ({ status: 'diffed', base: null, head: null, changedLines: lines });
    expect(hunkDigest(diff(['-a', '+b']))).toBe(hunkDigest(diff(['-a', '+b'])));
    expect(hunkDigest(diff(['-a', '+b']))).not.toBe(hunkDigest(diff(['-a', '+c'])));
    expect(hunkDigest({ status: 'untouched' })).toMatch(/^[0-9a-f]{64}$/);
  });

  it('reconstructBase reports the changed lines independent of the hunk header offsets', () => {
    const head = 'a\nb\nX\nd\n';
    const moved = 'z\nz\na\nb\nX\nd\n';
    const p1 = reconstructBase(head, { status: 'modified', additions: 1, deletions: 1, patch: '@@ -1,4 +1,4 @@\n a\n b\n-c\n+X\n d' });
    const p2 = reconstructBase(moved, { status: 'modified', additions: 1, deletions: 1, patch: '@@ -3,4 +3,4 @@\n a\n b\n-c\n+X\n d' });
    expect(p1.ok && p2.ok && p1.changedLines).toEqual(p2.ok ? p2.changedLines : null);
  });
});
