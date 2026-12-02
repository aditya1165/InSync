import type { EvidenceResponse, ItemRef } from '#shared/dto/evidence.ts';
import type { EvidenceRef, Excerpt } from '#shared/evidence.ts';
import type { ObservationOutcome } from '../commands/pipeline-api.ts';
import { availability } from '../rules/availability.ts';
import { contractDiff, diffOperation } from '../rules/contractDiff.ts';
import { prSubject, type SubjectKey } from '../rules/subjects.ts';
import { sha256Hex } from '../rules/text.ts';
import { pullKey } from '../sources/cache.ts';
import { lineRangeDigest, messageDigest, splitHunks } from '../sources/digests.ts';
import { isDeletedPlaceholder } from '../sources/fingerprints.ts';
import { observeComponent, observePull, observeThread, readPinnedFile } from '../sources/subjects.ts';
import { scopedSources, type PipelineDeps } from './context.ts';

type EvidenceContent = Pick<EvidenceResponse, 'availability' | 'deleted' | 'excerpt' | 'digestStatus'>;

const unavailable: EvidenceContent = { availability: 'unavailable', deleted: false, excerpt: null, digestStatus: 'unavailable' };

function available(excerpt: Excerpt, changed = false): EvidenceContent {
  return { availability: 'available', deleted: false, excerpt, digestStatus: changed ? 'changed' : 'same' };
}

function displayDiff(hunk: string, path: string): Excerpt | null {
  const [header = '', ...body] = hunk.split('\n');
  const range = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(header);
  if (!range) return null;
  let old = Number(range[1]);
  let next = Number(range[2]);
  const lines: Extract<Excerpt, { kind: 'diff' }>['lines'] = [];
  for (const line of body) {
    const text = line.slice(1);
    if (line.startsWith('+')) lines.push({ type: 'add', text, oldNo: null, newNo: next++ });
    if (line.startsWith('-')) lines.push({ type: 'remove', text, oldNo: old++, newNo: null });
    if (line.startsWith(' ')) lines.push({ type: 'context', text, oldNo: old++, newNo: next++ });
  }
  return { kind: 'diff', path, header, lines };
}

export function createEvidence(deps: PipelineDeps) {
  const { queries, commands, cache, urls } = deps;
  const allowed = new Set(deps.sources.slack.channels.filter((channel) => channel.whitelisted).map(({ id }) => id));
  const splitThread = (subject: SubjectKey) => {
    const [channel = '', rootTs = ''] = subject.id.split(':');
    return { channel, rootTs };
  };
  const author = (user: string) => {
    const entry = Object.entries(deps.roster.identities.fixture).find(([, identity]) => identity.slackUserId === user);
    const member = deps.roster.personas.find(({ id }) => id === entry?.[0]);
    return { personaId: member?.id ?? null, displayName: member?.displayName ?? 'Team member' };
  };
  const subjectPorts = (subject: SubjectKey, pinnedRefs: readonly string[] = []) => {
    const { channel, rootTs } = splitThread(subject);
    return scopedSources(deps, {
      window: null, pinnedRefs,
      trackedPrs: subject.kind === 'pr' ? [Number(subject.id)] : [],
      knownThreads: subject.kind === 'slack_thread' ? [{ channelId: channel, rootTs }] : [],
    });
  };

  async function refresh(subject: SubjectKey, epoch: number) {
    const expected = queries.getCurrentObservation(subject);
    const { channel, rootTs } = splitThread(subject);
    if (subject.kind === 'slack_thread' && !allowed.has(channel)) return null;
    const ports = subjectPorts(subject);
    const paths = subject.kind === 'component' ? queries.getComponentPaths(subject.id) : [];
    const raw = await (subject.kind === 'pr'
      ? observePull(ports.github, Number(subject.id), { workspaceDomain: deps.sources.slack.workspaceDomain })
      : subject.kind === 'component'
        ? observeComponent(ports.github, paths)
        : observeThread(ports.slack, channel, rootTs, { maxPages: deps.limits.slack.pageCapPerRun }));
    if (subject.kind === 'component' && JSON.stringify(paths) !== JSON.stringify(queries.getComponentPaths(subject.id))) return null;
    const outcome: ObservationOutcome = raw.kind === 'observed' ? {
      kind: 'observed', fingerprint: raw.fingerprint, expectedObservationNo: expected?.observationNo ?? null,
      ...('messageDigests' in raw ? { messageDigests: raw.messageDigests } : {}),
      ...('prState' in raw ? { prState: raw.prState, prHeadSha: raw.prHeadSha, baseRef: raw.baseRef, referencedThreads: raw.referencedThreads } : {}),
    } : { kind: raw.kind, code: raw.code };
    const saved = commands.installObservation({ subject, epoch, outcome, expected });
    if (!saved.ok || saved.value.status === 'refused') return null;
    if (subject.kind === 'slack_thread') {
      cache.threads.delete(subject.id);
      cache.wholeThreads.delete(subject.id);
    }
    if (subject.kind === 'pr') cache.pulls.delete(subject.id);
    if (raw.kind === 'observed') {
      if ('messages' in raw) {
        cache.threads.set(subject.id, raw.messages);
        cache.wholeThreads.set(subject.id, true);
      }
      if ('pull' in raw) cache.pulls.set(subject.id, { pull: raw.pull, files: raw.files });
    }
    return raw;
  }

  function fresh(subject: SubjectKey) {
    return availability([queries.getCurrentObservation(subject)], deps.clock.now(), deps.limits.evidence.ttlMinutes) === 'available';
  }

  async function get(personaId: string, ref: EvidenceRef, epoch: number): Promise<EvidenceResponse | null> {
    const target = queries.getEvidenceTarget(personaId, ref);
    if (!target) return null;
    const { subject, digest } = target;
    let url: string | null = null;
    let content = unavailable;
    if (ref.kind === 'slack_thread' || ref.kind === 'slack_msg') {
      const { channel, rootTs } = splitThread(subject);
      if (!allowed.has(channel)) return { ref, ...unavailable, openOriginal: null };
      let messages = fresh(subject) && cache.wholeThreads.get(subject.id) ? cache.threads.get(subject.id) : undefined;
      if (!messages) {
        const value = await refresh(subject, epoch);
        if (value?.kind === 'observed' && 'messages' in value) messages = value.messages;
      }
      const messageTs = ref.kind === 'slack_msg' ? ref.ts : rootTs;
      const inThread = messageTs !== rootTs || messages?.some((message) => message.ts !== rootTs);
      url = urls.slackPermalink(channel, messageTs, inThread ? rootTs : null);
      if (messages) {
        const visible = messages.filter((message) => !isDeletedPlaceholder(message) && (ref.kind === 'slack_thread' || message.ts === ref.ts));
        if (visible.length > 0) {
          content = available({ kind: 'slack', messages: visible.map((message) => ({
            ts: message.ts, author: author(message.user), text: message.text, edited: message.editedTs !== null,
            deleted: false, reactions: message.reactions.map((r) => ({ name: r.name, users: r.users.map(author) })),
          })) }, digest !== undefined && messageDigest(visible[0]!) !== digest);
        } else {
          content = { ...unavailable, deleted: true, digestStatus: 'changed' };
        }
      } else if (queries.getCurrentObservation(subject)?.deletedAt) {
        content = { ...unavailable, deleted: true, digestStatus: 'changed' };
      }
    } else if (ref.kind === 'file_lines') {
      url = urls.fileAtCommit(ref.path, ref.sha, ref);
      const expected = queries.getCurrentObservation(subject);
      const result = await readPinnedFile(subjectPorts(subject, [ref.sha]).github, ref.path, ref.sha);
      const actual = result.ok && result.file ? lineRangeDigest(result.file.content, ref.start, ref.end) : null;
      const saved = commands.installObservation({ epoch, subject, expected, outcome: { kind: 'pinned_read', ok: actual !== null } });
      if (saved.ok && saved.value.status !== 'refused' && result.ok && result.file && actual !== null) {
        const lines = result.file.content.replace(/\r\n/g, '\n').split('\n').slice(ref.start - 1, ref.end)
          .map((text, i) => ({ text, no: ref.start + i, highlight: true }));
        content = available({ kind: 'code', path: ref.path, sha: ref.sha, lines }, digest !== undefined && sha256Hex(lines.map(({ text }) => text).join('\n')) !== digest);
      }
    } else {
      const number = Number(subject.id);
      url = ref.kind === 'pr' ? urls.pullRequest(number) : urls.pullRequestFiles(number);
      let pull = fresh(prSubject(number)) ? cache.pulls.get(pullKey(number)) : undefined;
      if (!pull) {
        const value = await refresh(subject, epoch);
        if (value?.kind === 'observed' && 'pull' in value) pull = value;
      }
      if (pull && ref.kind === 'pr') {
        content = available({ kind: 'pr', number, title: pull.pull.title, state: pull.pull.state });
      } else if (pull && ref.kind === 'pr_hunk' && pull.pull.headSha === ref.headSha) {
        const file = pull.files.find(({ path }) => path === ref.path);
        const hunk = file?.patch && splitHunks(file.patch)[ref.hunkIndex];
        const excerpt = hunk ? displayDiff(hunk, ref.path) : null;
        if (excerpt) content = available(excerpt);
      } else if (pull && ref.kind === 'contract_op' && pull.pull.headSha === ref.sha) {
        const path = deps.sources.github.contractPath;
        const file = pull.files.find((item) => item.path === path || item.previousPath === path) ?? null;
        const head = file && file.status !== 'removed' ? await readPinnedFile(subjectPorts(subject, [ref.sha]).github, file.path, ref.sha) : null;
        const diff = await contractDiff({ file, headText: head?.ok ? head.file?.content ?? null : null });
        const operation = diffOperation(diff, { method: ref.method, pathTemplate: ref.path });
        if (operation.status === 'diffed') {
          const lines: Extract<Excerpt, { kind: 'contract' }>['lines'] = [];
          for (const change of operation.changes) {
            if (change.old !== null) lines.push({ type: 'remove', text: change.old });
            if (change.new !== null) lines.push({ type: 'add', text: change.new });
          }
          content = available({ kind: 'contract', method: ref.method, path: ref.path, lines });
        }
      }
    }
    return { ref, ...content, openOriginal: url === null ? null : { url, needsAccess: true } };
  }

  return {
    get,
    async retry(personaId: string, ref: ItemRef, epoch: number) {
      const target = queries.getEvidenceItem(personaId, ref, deps.clock.now());
      if (!target) return null;
      // Refresh the PR first, since it can change which threads the impact cites.
      for (const subject of target.subjects.filter(({ kind }) => kind === 'pr')) await refresh(subject, epoch);
      const current = queries.getEvidenceItem(personaId, ref, deps.clock.now());
      if (!current || queries.getSettings().epoch !== epoch) return null;
      for (const subject of current.subjects.filter(({ kind }) => kind !== 'pr')) await refresh(subject, epoch);
      return queries.getEvidenceItem(personaId, ref, deps.clock.now())?.item ?? null;
    },
  };
}
