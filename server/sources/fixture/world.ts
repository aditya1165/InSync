// The fixture world: the scenario's Slack and GitHub state rebased on a reset time, with the timeline
// mutations of the fixture-control interface. The fixture adapters read it through the gate.
//
// Modeling choices (behave like the live services in every way the design relies on):
// - An item timed after the clock (a message, a PR) isn't visible yet, as live services never return
//   the future.
// - E-1 observed that deleted replies disappear, a deleted lone root returns thread_not_found,
//   and a deleted root with replies becomes a "tombstone" placeholder. The fixture also removes that
//   placeholder when the last reply is gone.
// - A PR's base is the default branch at reset time (its fork point); its head is that base plus the
//   PR's head files. A push replaces the head files (the head becomes fork point + the given files) and
//   regenerates the patches; a merge into the default branch writes the PR's changes onto it.
import { fixtureTime, fixtureTs } from '#shared/fixtures/time.ts';
import type { PrState } from '#shared/enums.ts';
import type { IssueListingItem } from '../normalize.ts';
import type { ClockPort, PullDetail, PullFile, SlackMessage, SlackReaction } from '../ports.ts';
import { compareSlackTs, isoToSlackTs } from '../slackTime.ts';
import { DELETED_PLACEHOLDER_SUBTYPE } from '../fingerprints.ts';
import type { TimelineControl } from './control.ts';
import { generatePatch, syntheticCommitSha } from './git.ts';
import type { FixtureScenario } from './scenario.ts';

export type ThreadLookup =
  | { readonly kind: 'ok'; readonly messages: readonly SlackMessage[] }
  | { readonly kind: 'channel_not_found' }
  | { readonly kind: 'thread_not_found' }
  /** The ts belongs to a message timed after the clock: not posted yet, so not a deletion. */
  | { readonly kind: 'not_yet_posted' };

export interface SlackWorld {
  channel(channelId: string): { readonly id: string; readonly name: string } | null;
  /** Visible roots (incl. deletion placeholders) newest first; null for an unknown channel. */
  roots(channelId: string): readonly SlackMessage[] | null;
  /** The root then every visible reply, oldest first; `ts` may be the root's or any reply's (as conversations.replies). */
  thread(channelId: string, ts: string): ThreadLookup;
}

export interface GitHubWorld {
  readonly owner: string;
  readonly name: string;
  defaultBranchHead(): { readonly branch: string; readonly sha: string };
  /** Visible PRs (created and last updated at or before now). */
  pulls(): readonly PullDetail[];
  pull(number: number): PullDetail | null;
  pullFiles(number: number): readonly PullFile[] | null;
  /** The files at a ref (the default branch name, or a current or earlier main or PR head SHA). */
  filesAt(ref: string): ReadonlyMap<string, string> | null;
  /** The PR whose current or earlier head is `ref`, if any (fault matching). */
  pullForRef(ref: string): number | null;
  /** The raw listing, PRs included as GitHub lists them. */
  issueListing(): readonly IssueListingItem[];
}

export interface FixtureWorld {
  readonly slack: SlackWorld;
  readonly github: GitHubWorld;
  readonly timeline: TimelineControl;
  readonly resetAt: string;
  /** Rebuilds the state from the scenario, rebased on `resetAt`; timeline mutations are discarded. */
  reset(resetAt: string): void;
}

/** Slack's placeholder text and author for a deleted root with replies. Provisional until E-1. */
const PLACEHOLDER_TEXT = 'This message was deleted.';
const PLACEHOLDER_USER = 'USLACKBOT';

interface Msg {
  readonly ts: string;
  user: string;
  text: string;
  editedTs: string | null;
  /** The root's ts for a reply; null for a root. */
  readonly rootTs: string | null;
  reactions: Array<{ name: string; users: string[] }>;
  deleted: boolean;
}

interface Channel {
  readonly id: string;
  readonly name: string;
  readonly messages: Map<string, Msg>;
}

interface Pr {
  readonly number: number;
  title: string;
  body: string;
  readonly author: string;
  state: PrState;
  baseRef: string;
  headSha: string;
  readonly createdAt: string;
  updatedAt: string;
  files: PullFile[];
  /** The default branch at the fork point. */
  readonly base: ReadonlyMap<string, string>;
  readonly heads: Set<string>;
}

interface State {
  resetAt: string;
  channels: Map<string, Channel>;
  mainSha: string;
  mainFiles: Map<string, string>;
  snapshots: Map<string, ReadonlyMap<string, string>>;
  prs: Map<number, Pr>;
}

function headSnapshot(base: ReadonlyMap<string, string>, files: readonly PullFile[], contents: Readonly<Record<string, string>>): Map<string, string> {
  const snapshot = new Map(base);
  for (const f of files) {
    if (f.status === 'removed') snapshot.delete(f.path);
    if (f.status === 'renamed' && f.previousPath !== null) snapshot.delete(f.previousPath);
  }
  for (const [path, content] of Object.entries(contents)) snapshot.set(path, content);
  return snapshot;
}

/** `{{slack-permalink:<channelId>:<offsetMinutes>:<seq>}}` in a PR body → that message's permalink at this reset time. */
const PERMALINK_TOKEN = /\{\{slack-permalink:([A-Z0-9]+):(-?\d+):(\d+)\}\}/g;
export function expandPermalinks(text: string, resetAt: string, permalink: (channelId: string, ts: string) => string): string {
  return text.replace(PERMALINK_TOKEN, (_, channelId: string, offset: string, seq: string) =>
    permalink(channelId, fixtureTs(resetAt, { offsetMinutes: Number(offset), seq: Number(seq) })),
  );
}

type Permalink = (channelId: string, ts: string) => string;

function build(scenario: FixtureScenario, resetAt: string, permalink: Permalink): State {
  const channels = new Map<string, Channel>();
  for (const c of scenario.slack.channels.channels) channels.set(c.id, { id: c.id, name: c.name, messages: new Map() });
  for (const thread of scenario.slack.threads) {
    const channel = channels.get(thread.channelId);
    if (!channel) continue;
    const rootTs = thread.messages[0] ? fixtureTs(resetAt, thread.messages[0].id) : null;
    thread.messages.forEach((m, i) => {
      const ts = fixtureTs(resetAt, m.id);
      channel.messages.set(ts, {
        ts,
        user: m.user,
        text: m.text,
        editedTs: m.editedAtOffsetMinutes === null ? null : fixtureTs(resetAt, { offsetMinutes: m.editedAtOffsetMinutes, seq: 0 }),
        rootTs: i === 0 ? null : rootTs,
        reactions: m.reactions.map((r) => ({ name: r.name, users: [...r.users] })),
        deleted: false,
      });
    });
  }

  const { repo } = scenario.github;
  const mainFiles = new Map(Object.entries(scenario.github.mainFiles));
  const snapshots = new Map<string, ReadonlyMap<string, string>>([[repo.headSha, new Map(mainFiles)]]);
  const forkFiles = new Map(Object.entries(scenario.github.forkFiles ?? scenario.github.mainFiles));
  const prs = new Map<number, Pr>();
  for (const p of scenario.github.prs) {
    const base = new Map(forkFiles);
    const files: PullFile[] = p.files.map((f) => ({ ...f }));
    snapshots.set(p.headSha, headSnapshot(base, files, scenario.github.prFiles[p.number] ?? {}));
    prs.set(p.number, {
      number: p.number,
      title: p.title,
      body: expandPermalinks(p.body, resetAt, permalink),
      author: p.author,
      state: p.state,
      baseRef: p.baseRef,
      headSha: p.headSha,
      createdAt: fixtureTime(resetAt, p.createdOffsetMinutes),
      updatedAt: fixtureTime(resetAt, p.updatedOffsetMinutes),
      files,
      base,
      heads: new Set([p.headSha]),
    });
  }
  return { resetAt, channels, mainSha: repo.headSha, mainFiles, snapshots, prs };
}

export function createFixtureWorld(
  scenario: FixtureScenario,
  options: { readonly clock: ClockPort; readonly resetAt: string; readonly permalink?: Permalink },
): FixtureWorld {
  const permalink: Permalink = options.permalink ?? ((channelId, ts) => `https://fixture.invalid/archives/${channelId}/p${ts.replace('.', '')}`);
  const { clock } = options;
  const { repo, issues } = scenario.github;
  let state = build(scenario, options.resetAt, permalink);

  const nowTs = () => isoToSlackTs(clock.now());
  const visible = (ts: string) => compareSlackTs(ts, nowTs()) <= 0;
  const pullVisible = (pr: Pr) => Date.parse(pr.createdAt) <= Date.parse(clock.now());
  const sortTs = (a: Msg, b: Msg) => compareSlackTs(a.ts, b.ts);

  // ── Slack reads ──
  const repliesOf = (channel: Channel, rootTs: string) =>
    [...channel.messages.values()].filter((m) => m.rootTs === rootTs && visible(m.ts)).sort(sortTs);

  const toMessage = (m: Msg, replies: readonly Msg[]): SlackMessage => {
    const root = m.rootTs === null;
    const reactions: SlackReaction[] = m.deleted ? [] : m.reactions.map((r) => ({ name: r.name, users: [...r.users] }));
    return {
      ts: m.ts,
      user: m.deleted ? PLACEHOLDER_USER : m.user,
      text: m.deleted ? PLACEHOLDER_TEXT : m.text,
      editedTs: m.deleted ? null : m.editedTs,
      threadTs: root ? (replies.length > 0 ? m.ts : null) : m.rootTs,
      replyCount: root ? replies.length : 0,
      latestReply: root ? (replies.at(-1)?.ts ?? null) : null,
      reactions,
      subtype: m.deleted ? DELETED_PLACEHOLDER_SUBTYPE : null,
    };
  };

  /** A visible root and its visible replies, or null when the thread doesn't exist (yet, or any more). */
  const readable = (channel: Channel, rootTs: string): { root: Msg; replies: Msg[] } | null => {
    const root = channel.messages.get(rootTs);
    if (!root || root.rootTs !== null || !visible(root.ts)) return null;
    const replies = repliesOf(channel, rootTs);
    if (root.deleted && replies.length === 0) return null;
    return { root, replies };
  };

  const slack: SlackWorld = {
    channel(channelId) {
      const c = state.channels.get(channelId);
      return c ? { id: c.id, name: c.name } : null;
    },
    roots(channelId) {
      const channel = state.channels.get(channelId);
      if (!channel) return null;
      const roots: SlackMessage[] = [];
      for (const m of channel.messages.values()) {
        if (m.rootTs !== null) continue;
        const thread = readable(channel, m.ts);
        if (thread) roots.push(toMessage(thread.root, thread.replies));
      }
      return roots.sort((a, b) => compareSlackTs(b.ts, a.ts));
    },
    thread(channelId, ts) {
      const channel = state.channels.get(channelId);
      if (!channel) return { kind: 'channel_not_found' };
      const message = channel.messages.get(ts);
      if (message && !visible(message.ts)) return { kind: 'not_yet_posted' };
      const thread = readable(channel, message?.rootTs ?? ts);
      if (!thread) return { kind: 'thread_not_found' };
      return { kind: 'ok', messages: [toMessage(thread.root, thread.replies), ...thread.replies.map((r) => toMessage(r, []))] };
    },
  };

  // ── GitHub reads ──
  const detail = (pr: Pr): PullDetail => ({
    number: pr.number,
    title: pr.title,
    state: pr.state,
    createdAt: pr.createdAt,
    updatedAt: pr.updatedAt,
    authorLogin: pr.author,
    body: pr.body,
    headSha: pr.headSha,
    baseRef: pr.baseRef,
    merged: pr.state === 'merged',
  });
  const visiblePr = (number: number): Pr | null => {
    const pr = state.prs.get(number);
    return pr && pullVisible(pr) ? pr : null;
  };

  const github: GitHubWorld = {
    owner: repo.owner,
    name: repo.name,
    defaultBranchHead: () => ({ branch: repo.defaultBranch, sha: state.mainSha }),
    pulls: () =>
      [...state.prs.values()].filter((pr) => pullVisible(pr) && Date.parse(pr.updatedAt) <= Date.parse(clock.now())).map(detail),
    pull(number) {
      const pr = visiblePr(number);
      return pr ? detail(pr) : null;
    },
    pullFiles(number) {
      const pr = visiblePr(number);
      return pr ? pr.files.map((f) => ({ ...f })) : null;
    },
    filesAt(ref) {
      if (ref === repo.defaultBranch) return state.mainFiles;
      return state.snapshots.get(ref) ?? null;
    },
    pullForRef(ref) {
      for (const pr of state.prs.values()) if (pr.heads.has(ref)) return pr.number;
      return null;
    },
    issueListing: () => [
      ...issues.issues.map((i) => ({ number: i.number, title: i.title, state: i.state, assigneeLogins: [...i.assignees], isPullRequest: false })),
      ...[...state.prs.values()]
        .filter(pullVisible)
        .map((pr) => ({ number: pr.number, title: pr.title, state: pr.state === 'open' || pr.state === 'draft' ? ('open' as const) : ('closed' as const), assigneeLogins: [], isPullRequest: true })),
    ],
  };

  // ── Timeline ──
  const channelOf = (channelId: string): Channel => {
    const channel = state.channels.get(channelId);
    if (!channel) throw new Error(`fixture timeline: unknown channel ${channelId}`);
    return channel;
  };
  const messageOf = (channelId: string, id: { offsetMinutes: number; seq: number }): { channel: Channel; message: Msg } => {
    const channel = channelOf(channelId);
    const message = channel.messages.get(fixtureTs(state.resetAt, id));
    if (!message) throw new Error(`fixture timeline: no message ${id.offsetMinutes}:${id.seq} in ${channelId}`);
    return { channel, message };
  };
  const prOf = (number: number): Pr => {
    const pr = state.prs.get(number);
    if (!pr) throw new Error(`fixture timeline: unknown PR #${number}`);
    return pr;
  };
  const touch = (pr: Pr) => {
    pr.updatedAt = clock.now();
  };
  const setMain = (files: Map<string, string>, sha: string) => {
    state.mainFiles = files;
    state.mainSha = sha;
    state.snapshots.set(sha, new Map(files));
  };

  const timeline: TimelineControl = {
    postMessage({ channelId, id, user, text, threadRoot }) {
      const channel = channelOf(channelId);
      const ts = fixtureTs(state.resetAt, id);
      if (channel.messages.has(ts)) throw new Error(`fixture timeline: ${ts} already exists in ${channelId}`);
      let rootTs: string | null = null;
      if (threadRoot !== null) {
        const root = channel.messages.get(fixtureTs(state.resetAt, threadRoot));
        if (!root || root.rootTs !== null) throw new Error('fixture timeline: a reply needs an existing root');
        if (compareSlackTs(ts, root.ts) <= 0) throw new Error('fixture timeline: a reply must come after its root');
        rootTs = root.ts;
      }
      channel.messages.set(ts, { ts, user, text, editedTs: null, rootTs, reactions: [], deleted: false });
    },
    editMessage({ channelId, id, text }) {
      const { message } = messageOf(channelId, id);
      message.text = text;
      message.editedTs = nowTs();
    },
    deleteMessage({ channelId, id }) {
      const { channel, message } = messageOf(channelId, id);
      if (message.rootTs !== null) {
        channel.messages.delete(message.ts);
        const root = channel.messages.get(message.rootTs);
        const left = [...channel.messages.values()].some((m) => m.rootTs === message.rootTs);
        if (root?.deleted && !left) channel.messages.delete(root.ts);
        return;
      }
      const hasReplies = [...channel.messages.values()].some((m) => m.rootTs === message.ts);
      if (hasReplies) message.deleted = true;
      else channel.messages.delete(message.ts);
    },
    addReaction({ channelId, id, name, user }) {
      const { message } = messageOf(channelId, id);
      const reaction = message.reactions.find((r) => r.name === name);
      if (!reaction) message.reactions.push({ name, users: [user] });
      else if (!reaction.users.includes(user)) reaction.users.push(user);
    },
    removeReaction({ channelId, id, name, user }) {
      const { message } = messageOf(channelId, id);
      message.reactions = message.reactions
        .map((r) => (r.name === name ? { name: r.name, users: r.users.filter((u) => u !== user) } : r))
        .filter((r) => r.users.length > 0);
    },
    pushPr({ number, headFiles }) {
      const pr = prOf(number);
      const files: PullFile[] = [];
      const contents: Record<string, string> = {};
      for (const { path, content } of [...headFiles].sort((a, b) => (a.path < b.path ? -1 : 1))) {
        const before = pr.base.get(path) ?? null;
        const patch = generatePatch(before, content);
        if (patch.patch === null) continue;
        contents[path] = content;
        files.push({ path, status: before === null ? 'added' : 'modified', previousPath: null, additions: patch.additions, deletions: patch.deletions, patch: patch.patch });
      }
      const sha = syntheticCommitSha(['push', number, pr.headSha, contents]);
      pr.files = files;
      pr.headSha = sha;
      pr.heads.add(sha);
      state.snapshots.set(sha, headSnapshot(pr.base, files, contents));
      touch(pr);
    },
    editPrBody({ number, title, body }) {
      const pr = prOf(number);
      if (title !== undefined) pr.title = title;
      pr.body = body;
      touch(pr);
    },
    mergePr({ number, into, mode }) {
      const pr = prOf(number);
      pr.state = 'merged';
      pr.baseRef = into;
      touch(pr);
      if (into !== repo.defaultBranch) return;
      const head = state.snapshots.get(pr.headSha) ?? new Map<string, string>();
      const files = new Map(state.mainFiles);
      for (const f of pr.files) {
        if (f.status === 'renamed' && f.previousPath !== null) files.delete(f.previousPath);
        const content = head.get(f.path);
        if (f.status === 'removed' || content === undefined) files.delete(f.path);
        else files.set(f.path, content);
      }
      setMain(files, syntheticCommitSha(['merge', number, mode, pr.headSha, state.mainSha]));
    },
    setPrState({ number, state: next }) {
      const pr = prOf(number);
      pr.state = next;
      touch(pr);
    },
    changeDefaultBranchFile({ path, content }) {
      const files = new Map(state.mainFiles);
      if (content === null) files.delete(path);
      else files.set(path, content);
      setMain(files, syntheticCommitSha(['change', state.mainSha, path, content]));
    },
  };

  return {
    slack,
    github,
    timeline,
    get resetAt() {
      return state.resetAt;
    },
    reset(resetAt: string) {
      state = build(scenario, resetAt, permalink);
    },
  };
}
