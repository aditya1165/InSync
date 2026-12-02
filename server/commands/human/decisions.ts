// Set status (SM-1; design §8 status route, §9 item 9; R2-1, OV-4, V3, OV4-15, OV6-9, UD-28).
import type { HumanStatus } from '#shared/enums.ts';
import { deriveDecision } from '../../store/itemState.ts';
import type { DecisionSnapshot } from '../../store/snapshots.ts';
import { checkVersion, currentOf, fail, requireAction, type Tx } from '../core.ts';
import { decisionSnapshot } from '../entities.ts';
import { recomputeStaleLinks } from '../staleLinks.ts';

export interface SetStatusInput {
  readonly decisionId: string;
  readonly versionId: number;
  readonly observationId: number;
  readonly status: HumanStatus;
  readonly supersededBy: string | null;
  readonly expectedVersion: number;
}

export function setDecisionStatus(tx: Tx, input: SetStatusInput): { version: number } {
  const decision = tx.read.getDecision(input.decisionId) ?? fail('NOT_FOUND', `No decision ${input.decisionId}.`);
  const state = deriveDecision(tx.derive, decision);

  // The status binds to the version and thread observation the person was shown (R2-1, OV-4).
  if (input.versionId !== decision.currentVersionId || state.observation === null || input.observationId !== state.observation.id) {
    fail('CHANGED', 'This thread changed while you were reading.', currentOf(tx, 'decision', decision.id, decision.version, decisionSnapshot(decision)));
  }
  checkVersion(tx, 'decision', decision.id, decision.version, input.expectedVersion, decisionSnapshot(decision));

  if (input.status === 'superseded') {
    if (input.supersededBy === null) fail('VALIDATION', 'Superseded needs supersededBy (OV4-15).');
    if (input.supersededBy === decision.id || tx.read.getDecision(input.supersededBy) === null) {
      fail('VALIDATION', `supersededBy must name another existing decision, not ${input.supersededBy}.`);
    }
  } else if (input.supersededBy !== null) {
    fail('VALIDATION', 'supersededBy is only for Superseded.');
  }

  // Eligibility through the same derived state as the DTO: offered, evidence available, status allowed.
  requireAction(state.allowedActions(tx.actor), 'set_status', input.status);

  // Saving the status already held while "Changed since analysis" re-confirms (V3) or reaffirms (UD-28).
  const reaffirm = !state.materialPending && decision.humanStatus === input.status && state.changedSinceAnalysis;
  if (reaffirm && input.status === 'superseded' && input.supersededBy !== decision.supersededBy) {
    fail('VALIDATION', `Reaffirming Superseded keeps ${decision.supersededBy}; it can't change it.`);
  }

  const before = decisionSnapshot(decision);
  let after: DecisionSnapshot;
  let version: number;
  if (reaffirm) {
    // A non-material version with the fingerprints shown: the current reading's evidence, each cited
    // message at the digest the bound observation holds; a message no longer in the thread drops out.
    const observed = state.observation!.messageDigests ?? {};
    const evidence = state.current.evidence.filter((e) => observed[e.ts] !== undefined).map((e) => ({ ...e, digest: observed[e.ts]! }));
    const last = tx.read.listVersions(decision.id).at(-1)!;
    const versionId = tx.write.insertVersion({
      decisionId: decision.id,
      versionNo: last.versionNo + 1,
      summary: state.current.summary,
      aiStatus: state.current.aiStatus,
      evidence,
      sourceObservationId: state.observation!.id,
      promptVersion: state.current.promptVersion,
      at: tx.now,
      createdBy: 'person_reaffirm',
      createdByPersona: tx.actor,
      materialChangeFrom: null,
    });
    after = { ...before, humanVersionId: versionId, humanBy: tx.actor, humanAt: tx.now, createdVersionId: versionId };
    version = tx.write.updateDecision(decision.id, { current_version_id: versionId, human_version_id: versionId, human_by: tx.actor, human_at: tx.now });
  } else {
    after = { humanStatus: input.status, humanVersionId: input.versionId, humanBy: tx.actor, humanAt: tx.now, supersededBy: input.supersededBy };
    version = tx.write.updateDecision(decision.id, {
      human_status: input.status,
      human_version_id: input.versionId,
      human_by: tx.actor,
      human_at: tx.now,
      superseded_by: input.supersededBy,
    });
  }
  tx.audit('decision', decision.id, reaffirm ? 'reaffirm' : 'set_status', before, after);
  recomputeStaleLinks(tx, { decisionId: decision.id });
  return { version };
}
