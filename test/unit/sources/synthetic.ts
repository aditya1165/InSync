// A small synthetic fixture scenario in the frozen formats (shared/fixtures/*) for WP1's tests. Generic
// names only: no runbook text (WP7 owns the real scenario under fixtures/). Blob SHAs are computed here,
// independently of server/sources, as `git hash-object` would.
import { createHash } from 'node:crypto';
import type { SourceBlock } from '#shared/config.ts';
import { fixtureTs, type FixtureMessageRef } from '#shared/fixtures/time.ts';
import type { FixtureScenario, PrFixture, SlackThreadFixture } from '../../../server/sources/fixture/scenario.ts';

/** Reset time of the default testbed (whole seconds). */
export const START = '2026-03-01T12:00:00.000Z';
export const MINUTE = 1;
export const HOUR = 60;
export const DAY = 24 * 60;
export const DAY_MS = 24 * 3600 * 1000;

export const CH = { alpha: 'C0TALPHA1', beta: 'C0TBETA01', closed: 'C0TCLOSED', missing: 'C0TNOWHERE' } as const;
export const U = { one: 'U0TUSER01', two: 'U0TUSER02', three: 'U0TUSER03' } as const;
export const LOGIN = { one: 'tester-one', two: 'tester-two' } as const;
export const DOMAIN = 'test-ws.slack.com';
export const OWNER = 'test-owner';
export const REPO = 'test-repo';

export const blobSha = (content: string): string =>
  createHash('sha1').update(`blob ${Buffer.byteLength(content, 'utf8')}\0`).update(content, 'utf8').digest('hex');

/** A 40-hex SHA made of one repeated hex digit. */
export const sha = (digit: string): string => digit.repeat(40);

export const iso = (offsetMinutes: number, resetAt = START): string => new Date(Date.parse(resetAt) + offsetMinutes * 60_000).toISOString();
export const ts = (offsetMinutes: number, seq = 0, resetAt = START): string => fixtureTs(resetAt, { offsetMinutes, seq });
export const ref = (offsetMinutes: number, seq = 0): FixtureMessageRef => ({ offsetMinutes, seq });

export const SOURCES: SourceBlock = {
  slack: {
    workspaceDomain: DOMAIN,
    channels: [
      { id: CH.alpha, name: 'alpha', whitelisted: true },
      { id: CH.beta, name: 'beta', whitelisted: true },
      { id: CH.closed, name: 'closed', whitelisted: false },
      // Whitelisted in config but gone from Slack (config drift): reads get channel_not_found.
      { id: CH.missing, name: 'gone', whitelisted: true },
    ],
  },
  github: { owner: OWNER, repo: REPO, defaultBranch: 'main', contractPath: 'api/contract.yaml' },
};

const msg = (offsetMinutes: number, user: string, text: string, extra: Partial<SlackThreadFixture['messages'][number]> = {}, seq = 0) => ({
  id: ref(offsetMinutes, seq),
  user,
  text,
  editedAtOffsetMinutes: null,
  reactions: [],
  ...extra,
});

/** Thread roots by key, as offsets (minutes from reset). */
export const ROOT = {
  recent: -2 * DAY,
  lone: -1 * DAY,
  oldReply: -20 * DAY,
  oldQuiet: -21 * DAY,
  ancient: -50 * DAY,
  edited: -4 * DAY,
  beta: -3 * DAY,
  hidden: -2 * DAY + 5,
} as const;

export function syntheticThreads(): SlackThreadFixture[] {
  return [
    {
      key: 'RECENT',
      channelId: CH.alpha,
      messages: [
        msg(ROOT.recent, U.one, 'Proposal: rename the field.', { reactions: [{ name: 'white_check_mark', users: [U.two] }] }),
        msg(ROOT.recent + 30, U.two, 'Agreed.'),
        msg(ROOT.recent + 60, U.three, 'Noted, thanks.'),
      ],
    },
    { key: 'LONE', channelId: CH.alpha, messages: [msg(ROOT.lone, U.one, 'A new proposal with no replies yet.')] },
    {
      key: 'OLDREPLY',
      channelId: CH.alpha,
      messages: [msg(ROOT.oldReply, U.two, 'An older root.'), msg(-3 * DAY, U.one, 'A late reply inside the window.')],
    },
    {
      key: 'OLDQUIET',
      channelId: CH.alpha,
      messages: [msg(ROOT.oldQuiet, U.two, 'An older, quiet root.'), msg(-19 * DAY, U.one, 'An old reply.')],
    },
    {
      key: 'ANCIENT',
      channelId: CH.alpha,
      messages: [msg(ROOT.ancient, U.two, 'A root older than the lookback.'), msg(-2 * DAY + 1, U.one, 'A reply in the window.')],
    },
    {
      key: 'EDITED',
      channelId: CH.alpha,
      messages: [msg(ROOT.edited, U.one, 'Already edited before reset.', { editedAtOffsetMinutes: ROOT.edited + 10 })],
    },
    { key: 'BETA', channelId: CH.beta, messages: [msg(ROOT.beta, U.three, 'Beta root.'), msg(ROOT.beta + 5, U.one, 'Beta reply.')] },
    { key: 'HIDDEN', channelId: CH.closed, messages: [msg(ROOT.hidden, U.two, 'A thread in a channel that is not whitelisted.')] },
  ];
}

export const MAIN_FILES: Readonly<Record<string, string>> = {
  'api/contract.yaml': 'openapi: 3.0.0\npaths:\n  /things/{id}:\n    get:\n      summary: A thing\n',
  'web/widget.ts': 'export const a = 1;\nexport const b = 2;\n',
  'web/other.ts': 'export const other = true;\n',
  'web/lib/helper.ts': 'export const helper = 1;\n',
};

const WIDGET_HEAD = 'export const a = 1;\nexport const b = 3;\n';
const CONTRACT_HEAD = 'openapi: 3.0.0\npaths:\n  /things/{id}:\n    get:\n      summary: A renamed thing\n';
const OTHER_HEAD = 'export const other = false;\n';
const ADDED = 'export const added = 1;\n';

export const PATCH = {
  widget: '@@ -1,2 +1,2 @@\n export const a = 1;\n-export const b = 2;\n+export const b = 3;',
  // Missing its second line pair on purpose: a truncated patch is served verbatim (K-4, OV4-5).
  truncated: '@@ -1,1 +1,1 @@\n-export const other = true;',
  added: '@@ -0,0 +1,1 @@\n+export const added = 1;',
} as const;

/** A direct Slack permalink or, with threadTs, a permalink in thread context. */
export const permalink = (channelId: string, messageTs: string, threadTs?: string, domain = DOMAIN): string =>
  `https://${domain}/archives/${channelId}/p${messageTs.replace('.', '')}${threadTs ? `?thread_ts=${threadTs}&cid=${channelId}` : ''}`;

function pr(over: Partial<PrFixture> & Pick<PrFixture, 'number' | 'key' | 'files' | 'headFiles' | 'headSha'>): PrFixture {
  return {
    title: `Change ${over.key}`,
    body: '',
    author: LOGIN.two,
    state: 'open',
    baseRef: 'main',
    createdOffsetMinutes: -5 * DAY,
    updatedOffsetMinutes: -2 * DAY,
    ...over,
  };
}

export function syntheticPrs(): PrFixture[] {
  return [
    pr({
      number: 10,
      key: 'A',
      headSha: sha('a'),
      // A root permalink to a whitelisted thread and a reply permalink to a non-whitelisted one (X-5).
      body: `Implements ${permalink(CH.alpha, ts(ROOT.recent))}.\nSee also <${permalink(CH.closed, ts(ROOT.hidden + 1), ts(ROOT.hidden))}|this>.`,
      updatedOffsetMinutes: -1 * DAY,
      files: [{ path: 'web/widget.ts', status: 'modified', previousPath: null, additions: 1, deletions: 1, patch: PATCH.widget }],
      headFiles: [{ path: 'web/widget.ts', blobSha: blobSha(WIDGET_HEAD) }],
    }),
    pr({
      number: 11,
      key: 'B',
      headSha: sha('b'),
      state: 'draft',
      updatedOffsetMinutes: -3 * DAY,
      // GitHub omitted the patch (K-4).
      files: [{ path: 'api/contract.yaml', status: 'modified', previousPath: null, additions: 1, deletions: 1, patch: null }],
      headFiles: [{ path: 'api/contract.yaml', blobSha: blobSha(CONTRACT_HEAD) }],
    }),
    pr({
      number: 12,
      key: 'C',
      headSha: sha('c'),
      state: 'merged',
      updatedOffsetMinutes: -4 * DAY,
      files: [
        { path: 'web/other.ts', status: 'modified', previousPath: null, additions: 1, deletions: 1, patch: PATCH.truncated },
        { path: 'web/added.ts', status: 'added', previousPath: null, additions: 1, deletions: 0, patch: PATCH.added },
      ],
      headFiles: [
        { path: 'web/other.ts', blobSha: blobSha(OTHER_HEAD) },
        { path: 'web/added.ts', blobSha: blobSha(ADDED) },
      ],
    }),
    pr({
      number: 13,
      key: 'D',
      headSha: sha('d'),
      state: 'closed',
      createdOffsetMinutes: -30 * DAY,
      updatedOffsetMinutes: -25 * DAY,
      files: [{ path: 'web/lib/helper.ts', status: 'removed', previousPath: null, additions: 0, deletions: 1, patch: '@@ -1,1 +0,0 @@\n-export const helper = 1;' }],
      headFiles: [],
    }),
  ];
}

export const PR_FILES: Readonly<Record<number, Readonly<Record<string, string>>>> = {
  10: { 'web/widget.ts': WIDGET_HEAD },
  11: { 'api/contract.yaml': CONTRACT_HEAD },
  12: { 'web/other.ts': OTHER_HEAD, 'web/added.ts': ADDED },
  13: {},
};

export function syntheticScenario(): FixtureScenario {
  return {
    slack: {
      channels: {
        channels: [
          { id: CH.alpha, name: 'alpha' },
          { id: CH.beta, name: 'beta' },
          { id: CH.closed, name: 'closed' },
        ],
      },
      threads: syntheticThreads(),
    },
    github: {
      repo: {
        owner: OWNER,
        name: REPO,
        defaultBranch: 'main',
        headSha: sha('0'),
        files: Object.entries(MAIN_FILES).map(([path, content]) => ({ path, blobSha: blobSha(content) })),
      },
      issues: {
        issues: [
          { number: 1, title: 'Task one', body: 'First task.', assignees: [LOGIN.one], state: 'open' },
          { number: 2, title: 'Task two', body: 'Second task.', assignees: [LOGIN.one, LOGIN.two], state: 'closed' },
          { number: 3, title: 'Task three', body: 'Third task.', assignees: [LOGIN.two], state: 'open' },
        ],
      },
      prs: syntheticPrs(),
      mainFiles: { ...MAIN_FILES },
      prFiles: Object.fromEntries(Object.entries(PR_FILES).map(([n, files]) => [n, { ...files }])),
    },
  };
}

/** The scenario plus `count` extra lone roots in alpha, one hour apart, ending `endOffset` minutes from reset. */
export function withManyRoots(scenario: FixtureScenario, count: number, endOffset = -10 * HOUR): FixtureScenario {
  const extra: SlackThreadFixture[] = Array.from({ length: count }, (_, i) => ({
    key: `MANY${i}`,
    channelId: CH.alpha,
    messages: [msg(endOffset - i * HOUR, U.three, `Filler root ${i}.`, {}, 7)],
  }));
  return { ...scenario, slack: { ...scenario.slack, threads: [...scenario.slack.threads, ...extra] } };
}
