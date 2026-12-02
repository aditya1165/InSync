// Subject reads (plan §8 step 5; design §4 `source_observation`, §9 item 4): one fetch of a Slack thread,
// a PR or a component's files, returned as what installObservation needs (commands/pipeline-api
// ObservationOutcome, minus `expectedObservationNo`, which the pipeline reads before the fetch).
// A pinned-revision read (a citation's component commit, an assessment's PR head) reports its outcome
// only and has no fingerprint, so it can never install one (W2, OV5-5).
import type { PrState } from '#shared/enums.ts';
import type { CachedComponent, CachedPull } from './cache.ts';
import { messageDigests } from './digests.ts';
import { extractReferencedThreads, readWholeThread, type ReferencedThread } from './discovery.ts';
import { classifySourceError } from './errors.ts';
import { componentFiles, componentFingerprint, prFingerprint, threadFingerprint, type ComponentFile } from './fingerprints.ts';
import type { FileAtRef, GitHubPort, PullDetail, PullFile, SlackMessage, SlackPort, SlackReplyWindow } from './ports.ts';

export type ThreadObservation =
  | {
      readonly kind: 'observed';
      readonly fingerprint: string;
      readonly messageDigests: Readonly<Record<string, string>>;
      readonly messages: readonly SlackMessage[];
    }
  | { readonly kind: 'deleted'; readonly code: string }
  | { readonly kind: 'failed'; readonly code: string };

/** Maps a source error to deleted/failed; anything else (a guard refusal, a bug) is rethrown. */
function failure(error: unknown, allowDeleted: true): { kind: 'deleted' | 'failed'; code: string };
function failure(error: unknown, allowDeleted: false): { kind: 'failed'; code: string };
function failure(error: unknown, allowDeleted: boolean): { kind: 'deleted' | 'failed'; code: string } {
  const classified = classifySourceError(error);
  if (classified === null) throw error;
  return { kind: allowDeleted && classified.outcome === 'deleted' ? 'deleted' : 'failed', code: classified.code };
}

export async function observeThread(
  slack: SlackPort,
  channelId: string,
  rootTs: string,
  options: { readonly maxPages: number; readonly replyWindow?: SlackReplyWindow },
): Promise<ThreadObservation> {
  try {
    const messages = await readWholeThread(slack, channelId, rootTs, options.maxPages, options.replyWindow);
    return { kind: 'observed', fingerprint: threadFingerprint(messages), messageDigests: messageDigests(messages), messages };
  } catch (error) {
    return failure(error, true);
  }
}

export type PullObservation =
  | {
      readonly kind: 'observed';
      readonly fingerprint: string;
      readonly prState: PrState;
      readonly prHeadSha: string;
      readonly baseRef: string;
      /** Every thread the title and body link to, allowlisted or not (X-5). IDs only. */
      readonly referencedThreads: readonly ReferencedThread[];
      readonly pull: PullDetail;
      readonly files: readonly PullFile[];
    }
  | { readonly kind: 'failed'; readonly code: string };

export async function observePull(github: GitHubPort, number: number, options: {
  readonly workspaceDomain: string;
  readonly cached?: CachedPull;
  readonly listed?: PullDetail;
}): Promise<PullObservation> {
  try {
    // Reuse the patch only after a fresh authorized read confirms both revisions of the same PR.
    const { cached, listed } = options;
    const sameRevisions = (pull: PullDetail) => cached?.patchVerified && pull.number === number && pull.baseSha !== undefined
      && cached.pull.baseSha === pull.baseSha && cached.pull.baseRef === pull.baseRef && cached.pull.headSha === pull.headSha
      && cached.pull.state === pull.state;
    const pull = listed && sameRevisions(listed) ? listed : await github.getPull(number);
    const cachedFiles = sameRevisions(pull) ? cached?.files : undefined;
    const files = cachedFiles ?? await github.listPullFiles(number);
    if (!cachedFiles) {
      const latest = await github.getPull(number);
      if (latest.updatedAt !== pull.updatedAt || latest.baseSha !== pull.baseSha || prFingerprint(latest, []) !== prFingerprint(pull, [])) {
        return { kind: 'failed', code: 'pr_changed_during_read' };
      }
    }
    return {
      kind: 'observed',
      fingerprint: prFingerprint(pull, files),
      prState: pull.state,
      prHeadSha: pull.headSha,
      baseRef: pull.baseRef,
      referencedThreads: extractReferencedThreads([pull.title, pull.body], options.workspaceDomain),
      pull,
      files,
    };
  } catch (error) {
    return failure(error, false);
  }
}

export type ComponentObservation =
  | {
      readonly kind: 'observed';
      readonly fingerprint: string;
      readonly branch: string;
      readonly headSha: string;
      readonly files: readonly ComponentFile[];
      /** Mapped paths with no file at head (positive evidence, V-25). */
      readonly missingPaths: readonly string[];
    }
  | { readonly kind: 'failed'; readonly code: string };

/** The component's mapped paths at default-branch head. */
export async function observeComponent(github: GitHubPort, paths: readonly string[], cached?: CachedComponent): Promise<ComponentObservation> {
  try {
    const head = await github.getDefaultBranchHead();
    const samePaths = cached?.paths.length === paths.length && paths.every((path, index) => cached.paths[index] === path);
    const tree = samePaths && cached.headSha === head.sha ? cached.files : await github.getTree(head.sha);
    const files = componentFiles(paths, tree);
    return {
      kind: 'observed',
      fingerprint: componentFingerprint(files),
      branch: head.branch,
      headSha: head.sha,
      files,
      missingPaths: files.filter((f) => f.blobSha === null).map((f) => f.path),
    };
  } catch (error) {
    return failure(error, false);
  }
}

export type PinnedRead =
  | { readonly kind: 'pinned_read'; readonly ok: true; readonly file: FileAtRef | null }
  | { readonly kind: 'pinned_read'; readonly ok: false; readonly code: string };

export async function readPinnedFile(github: GitHubPort, path: string, sha: string): Promise<PinnedRead> {
  try {
    return { kind: 'pinned_read', ok: true, file: await github.getFileAtRef(path, sha) };
  } catch (error) {
    return { kind: 'pinned_read', ok: false, code: failure(error, false).code };
  }
}
