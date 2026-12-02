// Fingerprints and digests (plan §8 step 5): unit inputs to §14.19, §14.57, §14.66, §14.72 and §14.79.
import { describe, expect, it } from 'vitest';
import { hunkDigest, lineRangeDigest, messageDigest, messageDigests, splitHunks } from '../../../server/sources/digests.ts';
import { componentFiles, componentFingerprint, normalizeThread, prFingerprint, threadFingerprint } from '../../../server/sources/fingerprints.ts';
import type { PullDetail, SlackMessage } from '../../../server/sources/ports.ts';
import { CH, ROOT, U, blobSha, ref, sha, ts } from './synthetic.ts';
import { makeTestbed } from './testbed.ts';

const HEX64 = /^[0-9a-f]{64}$/;

async function readRecent(bed = makeTestbed()) {
  return (await bed.slack.readThread(CH.alpha, ts(ROOT.recent), null)).messages;
}

describe('thread fingerprint', () => {
  it('is a SHA-256, identical for identical content', async () => {
    const bed = makeTestbed();
    const first = threadFingerprint(await readRecent(bed));
    expect(first).toMatch(HEX64);
    expect(threadFingerprint(await readRecent(bed))).toBe(first);
    expect(threadFingerprint(await readRecent(makeTestbed()))).toBe(first);
  });

  it('changes with a same-timestamp edit (§14.19)', async () => {
    const bed = makeTestbed();
    const before = threadFingerprint(await readRecent(bed));
    bed.control.timeline.editMessage({ channelId: CH.alpha, id: ref(ROOT.recent + 30), text: 'Agreed!' });
    const after = await readRecent(bed);
    expect(after[1]?.ts).toBe(ts(ROOT.recent + 30));
    expect(threadFingerprint(after)).not.toBe(before);
  });

  it('changes with a reaction removal (§14.19), and with a new reply', async () => {
    const bed = makeTestbed();
    const before = threadFingerprint(await readRecent(bed));
    bed.control.timeline.removeReaction({ channelId: CH.alpha, id: ref(ROOT.recent), name: 'white_check_mark', user: U.two });
    const removed = threadFingerprint(await readRecent(bed));
    expect(removed).not.toBe(before);
    bed.control.timeline.postMessage({ channelId: CH.alpha, id: ref(-5), user: U.one, text: 'More.', threadRoot: ref(ROOT.recent) });
    expect(threadFingerprint(await readRecent(bed))).not.toBe(removed);
  });

  it('ignores the order Slack lists messages, reactions and reacting users in', async () => {
    const messages = await readRecent();
    const root = messages[0] as SlackMessage;
    const shuffled: SlackMessage[] = [
      messages[2] as SlackMessage,
      { ...root, reactions: [{ name: 'eyes', users: [U.three, U.one] }, ...root.reactions] },
      messages[1] as SlackMessage,
    ];
    const ordered: SlackMessage[] = [{ ...root, reactions: [...root.reactions, { name: 'eyes', users: [U.one, U.three] }] }, messages[1] as SlackMessage, messages[2] as SlackMessage];
    expect(threadFingerprint(shuffled)).toBe(threadFingerprint(ordered));
  });

  it('normalizes times relative to the root, so a rebased thread normalizes the same (E-9)', async () => {
    const normalized = normalizeThread(await readRecent());
    expect(normalized.map((m) => m.at)).toEqual(['0.000000', '1800.000000', '3600.000000']);
    expect(normalized[0]).toMatchObject({ user: U.one, edited: false, deleted: false, reactions: [{ name: 'white_check_mark', users: [U.two] }] });
  });
});

describe('per-message digests (§14.66 unit half, X9)', () => {
  it('are stable, keyed by ts, and change only for the edited message', async () => {
    const bed = makeTestbed();
    const before = messageDigests(await readRecent(bed));
    expect(Object.keys(before)).toEqual([ts(ROOT.recent), ts(ROOT.recent + 30), ts(ROOT.recent + 60)]);
    for (const digest of Object.values(before)) expect(digest).toMatch(HEX64);
    expect(messageDigests(await readRecent(bed))).toEqual(before);

    bed.control.timeline.editMessage({ channelId: CH.alpha, id: ref(ROOT.recent + 30), text: 'Agreed, edited.' });
    const after = messageDigests(await readRecent(bed));
    expect(after[ts(ROOT.recent + 30)]).not.toBe(before[ts(ROOT.recent + 30)]);
    expect(after[ts(ROOT.recent)]).toBe(before[ts(ROOT.recent)]);
    expect(after[ts(ROOT.recent + 60)]).toBe(before[ts(ROOT.recent + 60)]);
  });

  it('an unrelated new reply leaves the existing digests unchanged', async () => {
    const bed = makeTestbed();
    const before = messageDigests(await readRecent(bed));
    bed.control.timeline.postMessage({ channelId: CH.alpha, id: ref(-5), user: U.three, text: 'Unrelated.', threadRoot: ref(ROOT.recent) });
    const after = messageDigests(await readRecent(bed));
    expect(Object.keys(after)).toHaveLength(4);
    for (const [key, digest] of Object.entries(before)) expect(after[key]).toBe(digest);
  });

  it('a reaction change is a change of that message only (reaction evidence)', async () => {
    const bed = makeTestbed();
    const before = messageDigests(await readRecent(bed));
    bed.control.timeline.removeReaction({ channelId: CH.alpha, id: ref(ROOT.recent), name: 'white_check_mark', user: U.two });
    const after = messageDigests(await readRecent(bed));
    expect(after[ts(ROOT.recent)]).not.toBe(before[ts(ROOT.recent)]);
    expect(after[ts(ROOT.recent + 30)]).toBe(before[ts(ROOT.recent + 30)]);
  });

  it('a deleted reply or a deleted root placeholder has no digest', async () => {
    const bed = makeTestbed();
    bed.control.timeline.deleteMessage({ channelId: CH.alpha, id: ref(ROOT.recent + 30) });
    bed.control.timeline.deleteMessage({ channelId: CH.alpha, id: ref(ROOT.recent) });
    expect(Object.keys(messageDigests(await readRecent(bed)))).toEqual([ts(ROOT.recent + 60)]);
  });

  it('does not depend on the timestamp or the edited ts (A-7)', async () => {
    const [root] = await readRecent();
    if (!root) throw new Error('no root');
    expect(messageDigest({ ...root, ts: '1000000000.000001', threadTs: null, editedTs: '1000000001.000000' })).toBe(messageDigest(root));
    expect(messageDigest({ ...root, text: `${root.text} ` })).not.toBe(messageDigest(root));
    expect(messageDigest({ ...root, user: U.three })).not.toBe(messageDigest(root));
  });
});

describe('PR fingerprint', () => {
  async function current(bed: ReturnType<typeof makeTestbed>, number = 10) {
    return prFingerprint(await bed.github.getPull(number), await bed.github.listPullFiles(number));
  }

  it('is stable for identical content and ignores the update time', async () => {
    const bed = makeTestbed();
    const fp = await current(bed);
    expect(fp).toMatch(HEX64);
    expect(await current(bed)).toBe(fp);
    const pull = await bed.github.getPull(10);
    const files = await bed.github.listPullFiles(10);
    const later: PullDetail = { ...pull, updatedAt: '2030-01-01T00:00:00.000Z' };
    expect(prFingerprint(later, files)).toBe(fp);
  });

  it('changes with a body edit (OV4-12), a merge with an unchanged head (OV5-10, §14.72) and a base-branch change', async () => {
    const bed = makeTestbed();
    const start = await current(bed);
    bed.control.timeline.editPrBody({ number: 10, body: 'Implements DEC-1.' });
    const edited = await current(bed);
    expect(edited).not.toBe(start);
    bed.control.timeline.mergePr({ number: 10, into: 'main', mode: 'merge' });
    expect((await bed.github.getPull(10)).headSha).toBe(sha('a'));
    const merged = await current(bed);
    expect(merged).not.toBe(edited);
    const pull = await bed.github.getPull(10);
    const files = await bed.github.listPullFiles(10);
    expect(prFingerprint({ ...pull, baseRef: 'release-1' }, files)).not.toBe(merged);
  });

  it('changes with a force-push (head SHA and patch) and with the files patch alone', async () => {
    const bed = makeTestbed();
    const start = await current(bed);
    const pull = await bed.github.getPull(10);
    const files = await bed.github.listPullFiles(10);
    expect(prFingerprint(pull, files.map((f) => ({ ...f, patch: null })))).not.toBe(start);
    expect(prFingerprint({ ...pull, headSha: sha('f') }, files)).not.toBe(start);
    bed.control.timeline.pushPr({ number: 10, headFiles: [{ path: 'web/widget.ts', content: 'export const a = 9;\n' }] });
    expect(await current(bed)).not.toBe(start);
  });
});

describe('component fingerprint', () => {
  const tree = [
    { path: 'web/lib/helper.ts', blobSha: sha('1') },
    { path: 'web/lib/util.ts', blobSha: sha('2') },
    { path: 'web/widget.ts', blobSha: sha('3') },
  ];

  it('takes each mapped file, every file under a mapped directory, and null for a missing path', () => {
    expect(componentFiles(['web/widget.ts', 'web/lib', 'web/gone.ts'], tree)).toEqual([
      { path: 'web/gone.ts', blobSha: null },
      { path: 'web/lib/helper.ts', blobSha: sha('1') },
      { path: 'web/lib/util.ts', blobSha: sha('2') },
      { path: 'web/widget.ts', blobSha: sha('3') },
    ]);
  });

  it('changes with a blob change (§14.17, §14.79) and not with path order', () => {
    const files = componentFiles(['web/widget.ts', 'web/lib/helper.ts'], tree);
    const fp = componentFingerprint(files);
    expect(fp).toMatch(HEX64);
    expect(componentFingerprint([...files].reverse())).toBe(fp);
    const changed = componentFiles(['web/widget.ts', 'web/lib/helper.ts'], tree.map((e) => (e.path === 'web/widget.ts' ? { ...e, blobSha: blobSha('x') } : e)));
    expect(componentFingerprint(changed)).not.toBe(fp);
    expect(componentFingerprint(componentFiles(['web/widget.ts', 'web/lib/helper.ts', 'web/gone.ts'], tree))).not.toBe(fp);
  });
});

describe('hunk and line-range digests', () => {
  const patch = '@@ -1,2 +1,2 @@\n a\n-b\n+c\n@@ -10,2 +10,2 @@\n x\n-y\n+z\n\\ No newline at end of file';

  it('splits bare hunks, keeping the no-newline marker with its hunk', () => {
    expect(splitHunks(patch)).toEqual(['@@ -1,2 +1,2 @@\n a\n-b\n+c', '@@ -10,2 +10,2 @@\n x\n-y\n+z\n\\ No newline at end of file']);
    expect(splitHunks('')).toEqual([]);
  });

  it('gives each hunk its own stable digest', () => {
    const [first, second] = splitHunks(patch);
    if (!first || !second) throw new Error('two hunks expected');
    expect(hunkDigest(first)).toMatch(HEX64);
    expect(hunkDigest(first)).toBe(hunkDigest(first));
    expect(hunkDigest(first)).not.toBe(hunkDigest(second));
  });

  it('digests a 1-based inclusive line range; outside the file is null', () => {
    const content = 'one\ntwo\nthree\nfour\n';
    const digest = lineRangeDigest(content, 2, 3);
    expect(digest).toMatch(HEX64);
    expect(lineRangeDigest('zero\none\ntwo\nthree\n', 3, 4)).toBe(digest);
    expect(lineRangeDigest(content, 2, 2)).not.toBe(digest);
    expect(lineRangeDigest(content, 4, 5)).toBeNull();
    expect(lineRangeDigest(content, 0, 1)).toBeNull();
    expect(lineRangeDigest(content, 3, 2)).toBeNull();
  });
});
