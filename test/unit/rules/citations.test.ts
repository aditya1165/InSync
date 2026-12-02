// §14.9 (design §6 citations; C4, D20, INV-09, FR-IE-03): only a read access on one of the mapping's
// response identifiers is cited; a comment- or string-only match or another receiver is "Impact
// uncertain" with the line shown.
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { excerptRange, findCitations, type ComponentFile } from '../../../server/rules/citations.ts';
import { PROFILE_SETTINGS, PROFILE_SETTINGS_PATH } from './helpers/scenario.ts';

const COMMIT = 'c'.repeat(40);
const BLOB = 'b'.repeat(40);
const IDS = ['profile', 'useUserProfile'];

const file = (content: string, path = PROFILE_SETTINGS_PATH): ComponentFile => ({ path, content, blobSha: BLOB });
const cite = (content: string, fields = ['user_name'], ids = IDS) => findCitations({ files: [file(content)], componentSha: COMMIT, responseIdentifiers: ids, fields });

/** Wraps one statement in a small component so line numbers are predictable (the statement is line 3). */
const component = (statement: string) => `import { useUserProfile } from "../hooks/useUserProfile";\nexport function C({ id }: { id: string }) {\n${statement}\n  return null;\n}\n`;

describe('§14.9: cited reads', () => {
  it('cites profile.user_name in the runbook component, with commit, path, lines, blob and digest', () => {
    const { citations, uncertainReads } = cite(PROFILE_SETTINGS);
    expect(uncertainReads).toEqual([]);
    expect(citations).toHaveLength(1);
    const line = PROFILE_SETTINGS.split('\n').findIndex((l) => l.includes('profile.user_name')) + 1;
    const text = PROFILE_SETTINGS.split('\n')[line - 1]!;
    expect(citations[0]).toEqual({
      field: 'user_name',
      receiver: 'profile',
      path: PROFILE_SETTINGS_PATH,
      startLine: line,
      endLine: line,
      componentSha: COMMIT,
      blobSha: BLOB,
      digest: createHash('sha256').update(text, 'utf8').digest('hex'),
      ref: { kind: 'file_lines', path: PROFILE_SETTINGS_PATH, sha: COMMIT, start: line, end: line },
    });
  });

  it.each([
    ['profile.user_name', '  const n = profile.user_name;'],
    ['profile?.user_name', '  const n = profile?.user_name;'],
    ["profile['user_name']", "  const n = profile['user_name'];"],
    ['profile?.["user_name"]', '  const n = profile?.["user_name"];'],
    ['profile!.user_name', '  const n = profile!.user_name;'],
    ['const { user_name } = profile', '  const { user_name } = profile;'],
    ['const { id, user_name: name, ...rest } = profile', '  const { id, user_name: name, ...rest } = profile;'],
    ['a template literal expression', '  const n = `Hi ${profile.user_name}!`;'],
    ['a chained read', '  const n = profile.user_name.toUpperCase();'],
  ])('cites %s', (_name, statement) => {
    const { citations, uncertainReads } = cite(component(statement));
    expect(uncertainReads).toEqual([]);
    expect(citations.map((c) => [c.field, c.receiver, c.startLine])).toEqual([['user_name', 'profile', 3]]);
  });

  it('a closing JSX tag earlier on the line doesn’t hide a read', () => {
    const { citations } = cite(component('  const x = <div><p>{a.b}</p><p>{profile.user_name}</p></div>;'));
    expect(citations.map((c) => c.receiver)).toEqual(['profile']);
  });

  it('cites nested fields through a member chain or destructuring from a member chain', () => {
    expect(cite(component('  const c = profile.address.city;'), ['address.city']).citations).toHaveLength(1);
    expect(cite(component('  const { city } = profile.address;'), ['address.city']).citations).toHaveLength(1);
    expect(cite(component('  const { address: { city } } = profile;'), ['address.city']).citations).toHaveLength(1);
  });
});

describe('§14.9: "Impact uncertain" with the line shown', () => {
  it.each([
    ['a comment-only mention', '  // user_name is the login handle', null],
    ['a block comment', '  /* profile.user_name */', null],
    ['a string-only match', "  const key = t('user_name');", null],
    ['template text', '  const s = `user_name`;', null],
    ['another receiver', '  const n = session.user_name;', 'session'],
    ['destructuring from another receiver', '  const { user_name } = session;', 'session'],
    ['a deeper chain on a mapped root', '  const n = data.profile.user_name;', 'data.profile'],
    ['a bare identifier', '  const user_name = 1;', null],
  ])('%s', (_name, statement, receiver) => {
    const { citations, uncertainReads } = cite(component(statement));
    expect(citations).toEqual([]);
    expect(uncertainReads).toEqual([
      { field: 'user_name', receiver, path: PROFILE_SETTINGS_PATH, line: 3, ref: { kind: 'file_lines', path: PROFILE_SETTINGS_PATH, sha: COMMIT, start: 3, end: 3 } },
    ]);
  });

  it('a mention of a longer identifier is no match at all', () => {
    expect(cite(component('  const n = profile.user_name_v2;'))).toEqual({ citations: [], uncertainReads: [] });
  });

  it('no reference at all gives neither citations nor uncertain reads (classification says "Impact uncertain", INV-09)', () => {
    expect(cite(component('  const n = profile.avatar_url;'))).toEqual({ citations: [], uncertainReads: [] });
  });

  it('searches every component file and every field', () => {
    const result = findCitations({
      files: [file(component('  const a = profile.user_name;')), file(component('  const b = prefs.email_opt_in;'), 'frontend/src/components/B.tsx')],
      componentSha: COMMIT,
      responseIdentifiers: ['profile', 'prefs'],
      fields: ['user_name', 'email_opt_in'],
    });
    expect(result.citations.map((c) => [c.path, c.field]).sort()).toEqual([
      ['frontend/src/components/B.tsx', 'email_opt_in'],
      [PROFILE_SETTINGS_PATH, 'user_name'],
    ]);
  });
});

describe('excerptRange (rules.json citations.excerptContextLines)', () => {
  it('adds the context on each side and clamps to the file', () => {
    expect(excerptRange({ startLine: 20, endLine: 21 }, 100, 10)).toEqual({ start: 10, end: 31 });
    expect(excerptRange({ startLine: 3, endLine: 3 }, 8, 10)).toEqual({ start: 1, end: 8 });
  });
});
