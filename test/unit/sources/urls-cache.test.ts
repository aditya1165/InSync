// URL builders (plan §8 step 7; INV-14) and the raw TTL cache (plan §8 step 8; C9, NFR-PR-03).
import { describe, expect, it } from 'vitest';
import { createRawCache, createTtlCache, pullKey, threadKey } from '../../../server/sources/cache.ts';
import { createFakeClock } from '../../../server/sources/clock.ts';
import { extractReferencedThreads } from '../../../server/sources/discovery.ts';
import { SourceGuardError } from '../../../server/sources/guards.ts';
import { createUrlBuilders, GITHUB_HOST, isAllowlistedUrl } from '../../../server/sources/urls.ts';
import { CH, DOMAIN, OWNER, REPO, ROOT, START, permalink, sha, ts } from './synthetic.ts';

// Built per test, so each test fails on its own while the builders are stubs (tests first).
const builders = () => createUrlBuilders({ slackWorkspaceDomain: DOMAIN, githubOwner: OWNER, githubRepo: REPO });

describe('Slack permalinks', () => {
  it('builds a direct root, a threaded root and a reply permalink', () => {
    const root = ts(ROOT.recent);
    expect(builders().slackPermalink(CH.alpha, root)).toBe(`https://${DOMAIN}/archives/${CH.alpha}/p${root.replace('.', '')}`);
    const reply = ts(ROOT.recent + 30);
    expect(builders().slackPermalink(CH.alpha, reply, root)).toBe(permalink(CH.alpha, reply, root));
    expect(builders().slackPermalink(CH.alpha, root, root)).toBe(permalink(CH.alpha, root, root));
  });

  it('round-trips through referenced-thread extraction', () => {
    const root = ts(ROOT.recent);
    const links = [builders().slackPermalink(CH.alpha, root, root), builders().slackPermalink(CH.beta, ts(ROOT.beta + 5), ts(ROOT.beta))];
    expect(extractReferencedThreads([links.join(' ')], DOMAIN)).toEqual([
      { channelId: CH.alpha, rootTs: root },
      { channelId: CH.beta, rootTs: ts(ROOT.beta) },
    ]);
  });

  it('refuses malformed IDs', () => {
    expect(() => builders().slackPermalink('../evil', ts(0))).toThrow(SourceGuardError);
    expect(() => builders().slackPermalink(CH.alpha, '12.3')).toThrow(SourceGuardError);
  });
});

describe('GitHub links', () => {
  it('builds PR, PR files, issue and file-at-commit links for the allowlisted repo', () => {
    const base = `https://${GITHUB_HOST}/${OWNER}/${REPO}`;
    expect(builders().pullRequest(10)).toBe(`${base}/pull/10`);
    expect(builders().pullRequestFiles(10)).toBe(`${base}/pull/10/files`);
    expect(builders().issue(3)).toBe(`${base}/issues/3`);
    expect(builders().fileAtCommit('web/widget.ts', sha('a'))).toBe(`${base}/blob/${sha('a')}/web/widget.ts`);
    expect(builders().fileAtCommit('web/widget.ts', sha('a'), { start: 4, end: 9 })).toBe(`${base}/blob/${sha('a')}/web/widget.ts#L4-L9`);
    expect(builders().fileAtCommit('web/widget.ts', sha('a'), { start: 4, end: 4 })).toBe(`${base}/blob/${sha('a')}/web/widget.ts#L4`);
  });

  it('encodes path segments and refuses traversal, absolute paths, bad SHAs and bad numbers', () => {
    expect(builders().fileAtCommit('docs/a b#c.md', sha('a'))).toBe(`https://${GITHUB_HOST}/${OWNER}/${REPO}/blob/${sha('a')}/docs/a%20b%23c.md`);
    expect(() => builders().fileAtCommit('../secrets', sha('a'))).toThrow(SourceGuardError);
    expect(() => builders().fileAtCommit('/etc/passwd', sha('a'))).toThrow(SourceGuardError);
    expect(() => builders().fileAtCommit('web/widget.ts', 'main')).toThrow(SourceGuardError);
    expect(() => builders().fileAtCommit('web/widget.ts', sha('a'), { start: 5, end: 2 })).toThrow(SourceGuardError);
    expect(() => builders().pullRequest(0)).toThrow(SourceGuardError);
    expect(() => builders().issue(1.5)).toThrow(SourceGuardError);
  });
});

describe('host allowlist', () => {
  it('refuses a workspace domain outside slack.com', () => {
    for (const domain of ['evil.example.com', `${DOMAIN}.evil.io`, 'slack.com', 'EVIL']) {
      expect(() => createUrlBuilders({ slackWorkspaceDomain: domain, githubOwner: OWNER, githubRepo: REPO })).toThrow(SourceGuardError);
    }
  });

  it('refuses an owner or repo that could change the URL', () => {
    expect(() => createUrlBuilders({ slackWorkspaceDomain: DOMAIN, githubOwner: 'a/b', githubRepo: REPO })).toThrow(SourceGuardError);
    expect(() => createUrlBuilders({ slackWorkspaceDomain: DOMAIN, githubOwner: OWNER, githubRepo: '..' })).toThrow(SourceGuardError);
  });

  it('accepts only https URLs on an allowlisted host', () => {
    const hosts = [GITHUB_HOST, DOMAIN];
    expect(isAllowlistedUrl(`https://${GITHUB_HOST}/x`, hosts)).toBe(true);
    expect(isAllowlistedUrl(`https://${DOMAIN}/archives/x`, hosts)).toBe(true);
    expect(isAllowlistedUrl(`http://${GITHUB_HOST}/x`, hosts)).toBe(false);
    expect(isAllowlistedUrl('https://evil.example/x', hosts)).toBe(false);
    expect(isAllowlistedUrl(`https://${GITHUB_HOST}@evil.example/x`, hosts)).toBe(false);
    expect(isAllowlistedUrl(`https://${GITHUB_HOST}.evil.example/x`, hosts)).toBe(false);
    expect(isAllowlistedUrl('javascript:alert(1)', hosts)).toBe(false);
    expect(isAllowlistedUrl('not a url', hosts)).toBe(false);
  });
});

describe('TTL cache', () => {
  it('serves an entry until the TTL, then drops it (lazy expiry, no timers)', () => {
    const clock = createFakeClock(START);
    const cache = createTtlCache<string>({ clock, ttlMs: 60_000 });
    cache.set('k', 'v');
    expect(cache.get('k')).toBe('v');
    expect(cache.size).toBe(1);
    clock.advance(59_999);
    expect(cache.get('k')).toBe('v');
    clock.advance(1);
    expect(cache.get('k')).toBeUndefined();
    expect(cache.size).toBe(0);
  });

  it('a set restarts the entry age; delete and clear remove entries', () => {
    const clock = createFakeClock(START);
    const cache = createTtlCache<number>({ clock, ttlMs: 1000 });
    cache.set('a', 1);
    clock.advance(800);
    cache.set('a', 2);
    cache.set('b', 3);
    clock.advance(800);
    expect(cache.get('a')).toBe(2);
    cache.delete('a');
    expect(cache.get('a')).toBeUndefined();
    cache.clear();
    expect(cache.get('b')).toBeUndefined();
  });

  it('the raw cache holds threads and PRs for the evidence TTL and clears both on reset', () => {
    const clock = createFakeClock(START);
    const raw = createRawCache({ clock, ttlMinutes: 15 });
    raw.threads.set(threadKey(CH.alpha, ts(ROOT.recent)), []);
    raw.pulls.set(pullKey(10), { pull: {} as never, files: [] });
    expect(threadKey(CH.alpha, ts(ROOT.recent))).toBe(`${CH.alpha}:${ts(ROOT.recent)}`);
    clock.advance(14 * 60_000);
    expect(raw.threads.get(threadKey(CH.alpha, ts(ROOT.recent)))).toEqual([]);
    raw.clear();
    expect(raw.threads.size + raw.pulls.size).toBe(0);
    raw.pulls.set(pullKey(10), { pull: {} as never, files: [] });
    clock.advance(15 * 60_000);
    expect(raw.pulls.get(pullKey(10))).toBeUndefined();
  });
});
