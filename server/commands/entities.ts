// Snapshots of the human-controlled fields of each undoable entity (store/snapshots.ts), and the writes
// that apply one. Commands record a before and after snapshot on every human event; undo-latest applies
// the before-snapshot of the event it undoes (design §9 item 6).
import type { ComponentRow, DecisionRow, LinkRow, ReviewItemRow } from '../store/rows.ts';
import type { DecisionSnapshot, LinkSnapshot, MappingSnapshot, ReviewItemSnapshot } from '../store/snapshots.ts';
import type { ReadRepo } from '../store/repos/read.ts';
import type { Tx } from './core.ts';

export const reviewItemSnapshot = (r: ReviewItemRow): ReviewItemSnapshot => ({
  state: r.state,
  outcome: r.outcome,
  snoozeUntil: r.snoozeUntil,
  reviewedAssessmentId: r.reviewedAssessmentId,
  updatedSinceReview: r.updatedSinceReview,
});

export const linkSnapshot = (l: LinkRow): LinkSnapshot => ({
  state: l.state,
  origin: l.origin,
  decisionVersionId: l.decisionVersionId,
  decidedBy: l.decidedBy,
  decidedAt: l.decidedAt,
  rejectedAtHeadSha: l.rejectedAtHeadSha,
});

export const decisionSnapshot = (d: DecisionRow): DecisionSnapshot => ({
  humanStatus: d.humanStatus,
  humanVersionId: d.humanVersionId,
  humanBy: d.humanBy,
  humanAt: d.humanAt,
  supersededBy: d.supersededBy,
});

export function mappingSnapshot(read: ReadRepo, c: ComponentRow): MappingSnapshot {
  return {
    name: c.name,
    paths: read.getPaths(c.id),
    endpoints: read.getEndpoints(c.id),
    taskIds: read.getComponentTaskIds(c.id),
    mappingStatus: c.mappingStatus,
    verifiedBy: c.verifiedBy,
    verifiedAt: c.verifiedAt,
    verifiedVersion: c.verifiedVersion,
    removedAt: c.removedAt,
  };
}

export function applyReviewItem(tx: Tx, id: number, s: ReviewItemSnapshot): number {
  return tx.write.updateReviewItem(id, {
    state: s.state,
    outcome: s.outcome,
    snooze_until: s.snoozeUntil,
    reviewed_assessment_id: s.reviewedAssessmentId,
    updated_since_review: s.updatedSinceReview ? 1 : 0,
  });
}

export function applyLink(tx: Tx, id: number, s: LinkSnapshot): number {
  return tx.write.updateLink(id, {
    state: s.state,
    origin: s.origin,
    decision_version_id: s.decisionVersionId,
    decided_by: s.decidedBy,
    decided_at: s.decidedAt,
    rejected_at_head_sha: s.rejectedAtHeadSha,
  });
}

export function applyDecision(tx: Tx, id: string, s: DecisionSnapshot): number {
  return tx.write.updateDecision(id, {
    human_status: s.humanStatus,
    human_version_id: s.humanVersionId,
    human_by: s.humanBy,
    human_at: s.humanAt,
    superseded_by: s.supersededBy,
  });
}

/** A path, endpoint or response-identifier change: bumps mapping_version (V1-B). Order doesn't matter. */
export function isMaterialMappingChange(
  a: Pick<MappingSnapshot, 'paths' | 'endpoints'>,
  b: Pick<MappingSnapshot, 'paths' | 'endpoints'>,
): boolean {
  const paths = (m: Pick<MappingSnapshot, 'paths'>) => [...new Set(m.paths)].sort().join('\n');
  const endpoints = (m: Pick<MappingSnapshot, 'endpoints'>) =>
    m.endpoints
      .map((e) => `${e.method} ${e.pathTemplate} ${[...new Set(e.responseIdentifiers)].sort().join(',')}`)
      .sort()
      .join('\n');
  return paths(a) !== paths(b) || endpoints(a) !== endpoints(b);
}

/**
 * Write a mapping's content. A material change bumps mapping_version and clears verification and the
 * outdated mark in the same transaction (R2-16, V1-B, K-2); otherwise the verification fields given win.
 */
export function writeMapping(
  tx: Tx,
  current: ComponentRow,
  next: Pick<MappingSnapshot, 'name' | 'paths' | 'endpoints' | 'taskIds'> & Partial<Pick<MappingSnapshot, 'mappingStatus' | 'verifiedBy' | 'verifiedAt' | 'verifiedVersion' | 'removedAt'>>,
): number {
  const material = isMaterialMappingChange(mappingSnapshot(tx.read, current), next);
  if (material) {
    tx.write.replacePaths(current.id, [...new Set(next.paths)]);
    tx.write.replaceEndpoints(current.id, next.endpoints);
  }
  tx.write.replaceTaskLinks(current.id, [...new Set(next.taskIds)]);
  const verification = material
    ? { mapping_version: current.mappingVersion + 1, mapping_status: 'not_verified', verified_by: null, verified_at: null, verified_version: null, outdated_reason: null }
    : {
        mapping_status: next.mappingStatus ?? current.mappingStatus,
        verified_by: next.verifiedBy === undefined ? current.verifiedBy : next.verifiedBy,
        verified_at: next.verifiedAt === undefined ? current.verifiedAt : next.verifiedAt,
        verified_version: next.verifiedVersion === undefined ? current.verifiedVersion : next.verifiedVersion,
      };
  return tx.write.updateComponent(current.id, {
    name: next.name,
    ...verification,
    ...(next.removedAt === undefined ? {} : { removed_at: next.removedAt }),
    updated_at: tx.now,
  });
}
