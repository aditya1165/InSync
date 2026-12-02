// Link review and hand-made links (SM-2; design §8 link review; OV4-1, OV5-7, OV6-3, V5, X2, UD-23).
import { deriveLink } from '../../store/itemState.ts';
import { checkVersion, currentOf, fail, requireAction, type Tx } from '../core.ts';
import { linkSnapshot } from '../entities.ts';
import { recomputeStaleLinks } from '../staleLinks.ts';

export interface ReviewLinkInput {
  readonly linkId: number;
  readonly action: 'confirm' | 'reject';
  readonly decisionVersionId: number;
  readonly threadObservationId: number;
  readonly prObservationId: number;
  readonly expectedVersion: number;
}

export function reviewLink(tx: Tx, input: ReviewLinkInput): { version: number } {
  const link = tx.read.getLink(input.linkId);
  const state = link ? deriveLink(tx.derive, link) : null;
  if (!link || !state) fail('NOT_FOUND', `No link ${input.linkId}.`);

  // The decision version, thread observation and PR observation shown must all be current.
  if (
    input.decisionVersionId !== state.decision.current.id ||
    input.threadObservationId !== state.decision.observation?.id ||
    input.prObservationId !== state.prObservation?.id
  ) {
    fail('CHANGED', 'This decision, its Slack thread or this PR changed while you were reading.', currentOf(tx, 'pr_link', String(link.id), link.version, linkSnapshot(link)));
  }
  checkVersion(tx, 'pr_link', String(link.id), link.version, input.expectedVersion, linkSnapshot(link));
  requireAction(state.allowedActions(tx.actor), input.action === 'confirm' ? 'confirm_link' : 'reject_link');

  const before = linkSnapshot(link);
  const after = {
    ...before,
    state: input.action === 'confirm' ? ('confirmed' as const) : ('rejected' as const),
    decisionVersionId: input.decisionVersionId,
    decidedBy: tx.actor,
    decidedAt: tx.now,
    // The PR head the rejection was made at; a later head the AI matches resurfaces it (X2).
    rejectedAtHeadSha: input.action === 'reject' ? state.currentHeadSha : null,
  };
  tx.write.updateLink(link.id, {
    state: after.state,
    decision_version_id: after.decisionVersionId,
    decided_by: after.decidedBy,
    decided_at: after.decidedAt,
    rejected_at_head_sha: after.rejectedAtHeadSha,
  });
  tx.audit('pr_link', String(link.id), input.action, before, after);
  recomputeStaleLinks(tx, { decisionId: link.decisionId });
  return { version: tx.read.getLink(link.id)!.version };
}

/** Should (SM-2 "marked user-created"): link a PR by hand, Confirmed on the current version. */
export function createLink(tx: Tx, input: { decisionId: string; prNumber: number }): { version: number; linkId: number } {
  const decision = tx.read.getDecision(input.decisionId) ?? fail('NOT_FOUND', `No decision ${input.decisionId}.`);
  const existing = tx.read.getLinkByPair(decision.id, input.prNumber);
  if (existing && existing.state !== 'not_suggested') {
    fail('CONFLICT', `${decision.id} is already linked to PR ${input.prNumber}.`, currentOf(tx, 'pr_link', String(existing.id), existing.version, linkSnapshot(existing)));
  }
  const fields = { state: 'confirmed', origin: 'user', decision_version_id: decision.currentVersionId, decided_by: tx.actor, decided_at: tx.now, rejected_at_head_sha: null };
  let linkId: number;
  if (existing) {
    linkId = existing.id;
    tx.write.updateLink(linkId, fields);
  } else {
    linkId = tx.write.insertLink({ decision_id: decision.id, pr_number: input.prNumber, ...fields });
  }
  tx.audit('pr_link', String(linkId), 'create', existing ? linkSnapshot(existing) : null, linkSnapshot(tx.read.getLink(linkId)!));
  recomputeStaleLinks(tx, { decisionId: decision.id });
  return { version: tx.read.getLink(linkId)!.version, linkId };
}
