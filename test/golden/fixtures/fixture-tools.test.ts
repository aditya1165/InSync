// Unit tests for scripts/fixture-tools.ts (plan §13.1 "Fixture tools"): Git blob SHAs, GitHub-style
// patches and their line counts, permalink tokens, per-message digests and thread fingerprints, and the
// tree hash the canary test uses. They run now; nothing here reads a live source.
import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { SlackThreadFixture } from '#shared/fixtures/slack.ts';
import {
  applyGithubPatch,
  gitBlobSha,
  githubPatch,
  messageDigest,
  permalinkToken,
  permalinkTokens,
  syntheticCommitSha,
  threadFingerprint,
  treeHash,
} from '../../../scripts/fixture-tools.ts';

describe('gitBlobSha', () => {
  it('equals `git hash-object` for the empty blob and "hello\\n"', () => {
    expect(gitBlobSha('')).toBe('e69de29bb2d1d6434b8b29ae775ad8c2e48c5391');
    expect(gitBlobSha('hello\n')).toBe('ce013625030ba8dba906f756967f9e9ca394464a');
  });

  it('hashes UTF-8 bytes, not UTF-16 code units (git hash-object of "…\\n")', () => {
    expect(gitBlobSha('…\n')).toBe('2c247f39ca9cbdb69e64739936c0740357d105f6');
  });
});

describe('githubPatch', () => {
  const base = 'a\nb\nc\nd\ne\nf\ng\nh\ni\nj\nk\nl\n';

  it('produces bare @@ hunks with no file headers, like GitHub\'s `patch` field', () => {
    const { patch } = githubPatch(base, base.replace('b\n', 'B\n'));
    expect(patch.startsWith('@@ -1,5 +1,5 @@\n')).toBe(true);
    expect(patch).not.toMatch(/^(---|\+\+\+|diff |index )/m);
  });

  it('omits a count of one and starts an empty side at line 0, as git does', () => {
    expect(githubPatch('one\n', 'two\n').patch).toBe('@@ -1 +1 @@\n-one\n+two');
    expect(githubPatch('', 'x\ny\n').patch).toBe('@@ -0,0 +1,2 @@\n+x\n+y');
  });

  it('marks a missing final newline with "\\ No newline at end of file"', () => {
    expect(githubPatch('a\nb\n', 'a\nb').patch).toBe('@@ -1,2 +1,2 @@\n a\n-b\n+b\n\\ No newline at end of file');
  });

  it('counts added and removed lines across hunks', () => {
    const head = base.replace('b\n', 'B\n').replace('k\n', '') + 'm\nn\n';
    const result = githubPatch(base, head);
    expect(result.patch.match(/^@@ /gm)).toHaveLength(2);
    expect(result.additions).toBe(3);
    expect(result.deletions).toBe(2);
  });

  it('round-trips: the patch applied to the base gives the head, also with two hunks', () => {
    for (const head of [base.replace('b\n', 'B\n'), base.replace('b\n', 'B\n') + 'm', 'z\n' + base.replace('l\n', '')]) {
      expect(applyGithubPatch(base, githubPatch(base, head).patch)).toBe(head);
    }
  });

  it('refuses a patch that does not apply to the base', () => {
    const { patch } = githubPatch(base, base.replace('b\n', 'B\n'));
    expect(applyGithubPatch(base.replace('b\n', 'X\n'), patch)).toBe(false);
  });
});

describe('syntheticCommitSha', () => {
  const tree = [
    { path: 'a.txt', blobSha: gitBlobSha('a\n') },
    { path: 'b.txt', blobSha: gitBlobSha('b\n') },
  ];

  it('is a 40-hex ID that ignores entry order', () => {
    expect(syntheticCommitSha('main', tree)).toMatch(/^[0-9a-f]{40}$/);
    expect(syntheticCommitSha('main', [...tree].reverse())).toBe(syntheticCommitSha('main', tree));
  });

  it('changes with the label and with any blob', () => {
    expect(syntheticCommitSha('pr-5', tree)).not.toBe(syntheticCommitSha('main', tree));
    expect(syntheticCommitSha('main', [tree[0]!, { path: 'b.txt', blobSha: gitBlobSha('B\n') }])).not.toBe(syntheticCommitSha('main', tree));
  });
});

describe('permalink tokens (PR bodies name fixture threads without absolute timestamps)', () => {
  it('round-trips the channel and the message ref', () => {
    const token = permalinkToken('C0FXBACKAPI', { offsetMinutes: -8640, seq: 0 });
    expect(permalinkTokens(`as agreed in ${token}.`)).toEqual([{ channelId: 'C0FXBACKAPI', ref: { offsetMinutes: -8640, seq: 0 } }]);
  });

  it('finds every token and ignores ordinary text and real URLs', () => {
    const text = `${permalinkToken('C0FXBACKAPI', { offsetMinutes: -1, seq: 2 })} and ${permalinkToken('C0FXPRODINT', { offsetMinutes: 5, seq: 0 })}; see https://example.slack.com/archives/C1/p1`;
    expect(permalinkTokens(text).map((t) => t.channelId)).toEqual(['C0FXBACKAPI', 'C0FXPRODINT']);
    expect(permalinkTokens('no tokens here')).toEqual([]);
  });
});

describe('per-message digests and thread fingerprints (provisional until WP1; no absolute timestamps, WP0 §3.2 item 5)', () => {
  const thread: SlackThreadFixture = {
    key: 'X',
    channelId: 'C0FXBACKAPI',
    messages: [
      { id: { offsetMinutes: -100, seq: 0 }, user: 'UFX0PRIYA1', text: 'root', editedAtOffsetMinutes: null, reactions: [{ name: 'white_check_mark', users: ['UFX0SAM001'] }] },
      { id: { offsetMinutes: -90, seq: 0 }, user: 'UFX0SAM001', text: 'reply', editedAtOffsetMinutes: null, reactions: [] },
    ],
  };

  it('a message digest is SHA-256 hex, stable, and changes with the text or the author', () => {
    const d = messageDigest({ user: 'UFX0PRIYA1', text: 'root', reactions: [] });
    expect(d).toMatch(/^[0-9a-f]{64}$/);
    expect(messageDigest({ user: 'UFX0PRIYA1', text: 'root', reactions: [] })).toBe(d);
    expect(messageDigest({ user: 'UFX0PRIYA1', text: 'root (edited)', reactions: [] })).not.toBe(d);
    expect(messageDigest({ user: 'UFX0SAM001', text: 'root', reactions: [] })).not.toBe(d);
  });

  it('identical content gives an identical fingerprint, even with the timeline shifted', () => {
    const shifted = { ...thread, messages: thread.messages.map((m) => ({ ...m, id: { ...m.id, offsetMinutes: m.id.offsetMinutes - 43_200 } })) };
    expect(threadFingerprint(thread)).toMatch(/^[0-9a-f]{64}$/);
    expect(threadFingerprint(shifted)).toBe(threadFingerprint(thread));
  });

  it('an edit, a reaction removal and a new reply each change the fingerprint', () => {
    const fp = threadFingerprint(thread);
    const [root, reply] = thread.messages as [SlackThreadFixture['messages'][number], SlackThreadFixture['messages'][number]];
    expect(threadFingerprint({ messages: [{ ...root, text: 'root (edited)' }, reply] })).not.toBe(fp);
    expect(threadFingerprint({ messages: [{ ...root, reactions: [] }, reply] })).not.toBe(fp);
    expect(threadFingerprint({ messages: [root, reply, { ...reply, id: { offsetMinutes: -80, seq: 0 }, text: 'more' }] })).not.toBe(fp);
  });

  it('reaction order does not matter', () => {
    const two = [
      { name: 'eyes', users: ['UFX0ALEX01', 'UFX0SAM001'] },
      { name: 'white_check_mark', users: ['UFX0SAM001'] },
    ];
    const [root, reply] = thread.messages as [SlackThreadFixture['messages'][number], SlackThreadFixture['messages'][number]];
    const a = threadFingerprint({ messages: [{ ...root, reactions: two }, reply] });
    const b = threadFingerprint({ messages: [{ ...root, reactions: [...two].reverse().map((r) => ({ ...r, users: [...r.users].reverse() })) }, reply] });
    expect(a).toBe(b);
  });
});

describe('treeHash (the canary test checks that fixtures/ never changes)', () => {
  let dir: string | null = null;
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
    dir = null;
  });

  it('is stable, and changes when a file is edited, added or renamed', () => {
    dir = mkdtempSync(join(tmpdir(), 'caac-tree-'));
    mkdirSync(join(dir, 'sub'));
    writeFileSync(join(dir, 'a.json'), '{}\n');
    writeFileSync(join(dir, 'sub', 'b.txt'), 'b\n');
    const first = treeHash(dir);
    expect(first).toMatch(/^[0-9a-f]{64}$/);
    expect(treeHash(dir)).toBe(first);
    writeFileSync(join(dir, 'sub', 'b.txt'), 'B\n');
    const edited = treeHash(dir);
    expect(edited).not.toBe(first);
    writeFileSync(join(dir, 'c.txt'), 'c\n');
    const added = treeHash(dir);
    expect(added).not.toBe(edited);
    renameSync(join(dir, 'c.txt'), join(dir, 'd.txt'));
    expect(treeHash(dir)).not.toBe(added);
  });
});
