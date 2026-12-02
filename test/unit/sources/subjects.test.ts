// Subject reads (plan §8 step 5): what installObservation receives for a thread, a PR and a component;
// a pinned-revision read reports its outcome only (W2, OV5-5).
import { describe, expect, it, vi } from 'vitest';
import { messageDigests } from '../../../server/sources/digests.ts';
import { componentFiles, componentFingerprint, prFingerprint, threadFingerprint } from '../../../server/sources/fingerprints.ts';
import { observeComponent, observePull, observeThread, readPinnedFile } from '../../../server/sources/subjects.ts';
import { CH, DOMAIN, MAIN_FILES, ROOT, blobSha, ref, sha, ts } from './synthetic.ts';
import { makeTestbed } from './testbed.ts';

describe('observeThread', () => {
  it('returns the fingerprint and per-message digests of the whole thread', async () => {
    const { slack } = makeTestbed({ threadPageSize: 2 });
    const observation = await observeThread(slack, CH.alpha, ts(ROOT.recent), { maxPages: 10 });
    if (observation.kind !== 'observed') throw new Error(`expected observed, got ${observation.kind}`);
    expect(observation.messages).toHaveLength(3);
    expect(observation.fingerprint).toBe(threadFingerprint(observation.messages));
    expect(observation.messageDigests).toEqual(messageDigests(observation.messages));
  });

  it('a deleted thread is positive evidence of deletion (X7, X9)', async () => {
    const { slack, control } = makeTestbed();
    control.timeline.deleteMessage({ channelId: CH.alpha, id: ref(ROOT.lone) });
    await expect(observeThread(slack, CH.alpha, ts(ROOT.lone), { maxPages: 10 })).resolves.toEqual({ kind: 'deleted', code: 'thread_not_found' });
  });

  it('a lost channel, a rate limit or a page cap is a failure, never a deletion', async () => {
    const { slack, control } = makeTestbed({ threadPageSize: 1 });
    control.faults.inject({ port: 'slack', rootTs: ts(ROOT.recent) }, { port: 'slack', kind: 'channel_or_access', code: 'not_in_channel' }, 1);
    await expect(observeThread(slack, CH.alpha, ts(ROOT.recent), { maxPages: 10 })).resolves.toEqual({ kind: 'failed', code: 'not_in_channel' });
    await expect(observeThread(slack, CH.missing, ts(ROOT.recent), { maxPages: 10 })).resolves.toEqual({ kind: 'failed', code: 'channel_not_found' });
    await expect(observeThread(slack, CH.alpha, ts(ROOT.recent), { maxPages: 2 })).resolves.toEqual({ kind: 'failed', code: 'page_cap' });
  });

  it('a non-whitelisted channel is a failure (S-3), with zero calls', async () => {
    const { slack, control } = makeTestbed();
    await expect(observeThread(slack, CH.closed, ts(ROOT.hidden), { maxPages: 10 })).resolves.toEqual({ kind: 'failed', code: 'not_whitelisted' });
    expect(control.counters.count('slack')).toBe(0);
  });
});

describe('observePull', () => {
  it('returns the fingerprint, state, base branch and every referenced thread (X-5)', async () => {
    const { github } = makeTestbed();
    const observation = await observePull(github, 10, { workspaceDomain: DOMAIN });
    if (observation.kind !== 'observed') throw new Error('expected observed');
    expect(observation).toMatchObject({ prState: 'open', baseRef: 'main' });
    expect(observation.fingerprint).toBe(prFingerprint(observation.pull, observation.files));
    expect(observation.referencedThreads).toEqual([
      { channelId: CH.alpha, rootTs: ts(ROOT.recent) },
      { channelId: CH.closed, rootTs: ts(ROOT.hidden) },
    ]);
  });

  it('a failed or missing PR is a failure', async () => {
    const { github, control } = makeTestbed();
    await expect(observePull(github, 99, { workspaceDomain: DOMAIN })).resolves.toEqual({ kind: 'failed', code: '404' });
    control.faults.inject({ port: 'github', method: 'listPullFiles' }, { port: 'github', kind: 'rate_limited', code: '429' }, 1);
    await expect(observePull(github, 10, { workspaceDomain: DOMAIN })).resolves.toEqual({ kind: 'failed', code: '429' });
  });

  it('reuses verified files after one fresh read of the same base and head, and fetches again when the base changes', async () => {
    const { github } = makeTestbed();
    const pull = await github.getPull(10);
    const files = await github.listPullFiles(10);
    const cached = { pull: { ...pull, baseSha: sha('a') }, files, patchVerified: true as const };
    const getPull = vi.fn(async () => cached.pull);
    const listPullFiles = vi.fn(github.listPullFiles);
    const port = { ...github, getPull, listPullFiles };
    const options = { workspaceDomain: DOMAIN, cached };

    await expect(observePull(port, 10, options)).resolves.toMatchObject({ kind: 'observed', files });
    expect(getPull).toHaveBeenCalledTimes(1);
    expect(listPullFiles).not.toHaveBeenCalled();

    const listed = { ...cached.pull, title: 'Edited title on the same revision' };
    await expect(observePull(port, 10, { ...options, listed })).resolves.toMatchObject({ kind: 'observed', pull: { title: listed.title }, files });
    expect(getPull).toHaveBeenCalledTimes(1);

    getPull.mockResolvedValue({ ...cached.pull, baseSha: sha('b') });
    await expect(observePull(port, 10, options)).resolves.toMatchObject({ kind: 'observed', files });
    expect(getPull).toHaveBeenCalledTimes(3);
    expect(listPullFiles).toHaveBeenCalledTimes(1);
  });
});

describe('observeComponent', () => {
  it('fingerprints the mapped paths at default-branch head and lists missing paths', async () => {
    const { github, control } = makeTestbed();
    const observation = await observeComponent(github, ['web/widget.ts', 'web/lib', 'web/gone.ts']);
    if (observation.kind !== 'observed') throw new Error('expected observed');
    expect(observation).toMatchObject({ branch: 'main', headSha: sha('0'), missingPaths: ['web/gone.ts'] });
    expect(observation.files).toEqual([
      { path: 'web/gone.ts', blobSha: null },
      { path: 'web/lib/helper.ts', blobSha: blobSha(MAIN_FILES['web/lib/helper.ts'] ?? '') },
      { path: 'web/widget.ts', blobSha: blobSha(MAIN_FILES['web/widget.ts'] ?? '') },
    ]);
    expect(observation.fingerprint).toBe(componentFingerprint(componentFiles(['web/widget.ts', 'web/lib', 'web/gone.ts'], await github.getTree(sha('0')))));

    control.timeline.changeDefaultBranchFile({ path: 'web/widget.ts', content: 'export const a = 2;\n' });
    const after = await observeComponent(github, ['web/widget.ts', 'web/lib', 'web/gone.ts']);
    if (after.kind !== 'observed') throw new Error('expected observed');
    expect(after.fingerprint).not.toBe(observation.fingerprint);
    // A change elsewhere moves the head but not this component's fingerprint.
    control.timeline.changeDefaultBranchFile({ path: 'api/contract.yaml', content: 'openapi: 3.0.0\n' });
    const unrelated = await observeComponent(github, ['web/widget.ts', 'web/lib', 'web/gone.ts']);
    if (unrelated.kind !== 'observed') throw new Error('expected observed');
    expect(unrelated.headSha).not.toBe(after.headSha);
    expect(unrelated.fingerprint).toBe(after.fingerprint);
  });

  it('a GitHub failure is a failure ("could not inspect" keeps the mapping status, V-25)', async () => {
    const { github, control } = makeTestbed();
    control.faults.inject({ port: 'github', method: 'getTree' }, { port: 'github', kind: 'transient', code: '502' }, 1);
    await expect(observeComponent(github, ['web/widget.ts'])).resolves.toEqual({ kind: 'failed', code: '502' });
  });
});

describe('readPinnedFile (outcome only, OV5-5)', () => {
  it('reports the outcome and never a fingerprint', async () => {
    const { github, control } = makeTestbed();
    const ok = await readPinnedFile(github, 'web/widget.ts', sha('a'));
    expect(ok).toMatchObject({ kind: 'pinned_read', ok: true });
    expect(ok).not.toHaveProperty('fingerprint');
    expect(await readPinnedFile(github, 'web/missing.ts', sha('a'))).toEqual({ kind: 'pinned_read', ok: true, file: null });
    control.faults.inject({ port: 'github', method: 'getFileAtRef' }, { port: 'github', kind: 'transient', code: '502' }, 1);
    expect(await readPinnedFile(github, 'web/widget.ts', sha('a'))).toEqual({ kind: 'pinned_read', ok: false, code: '502' });
  });
});
