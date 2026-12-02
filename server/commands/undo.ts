// Undo-latest (D10, V-21; design §9 item 6): restore the before-snapshot of the latest non-undone human
// event on the entity, as a new version. Only the person whose action is the latest may undo it;
// anyone else gets 409 CONFLICT showing that action. AI readings (current_version_id, ai_*) are never
// part of a snapshot, so undo never moves them; derived state (Stale links) is recomputed.
import type { EntityType } from '#shared/enums.ts';
import type { ActionState } from '#shared/dto/common.ts';
import { deriveDecision, deriveImpact, deriveLink, deriveMapping } from '../store/itemState.ts';
import type { DecisionSnapshot, LinkSnapshot, MappingSnapshot, ReviewItemSnapshot } from '../store/snapshots.ts';
import { checkVersion, fail, personRef, requireAction, type Tx } from './core.ts';
import {
  applyDecision,
  applyLink,
  applyReviewItem,
  decisionSnapshot,
  linkSnapshot,
  mappingSnapshot,
  reviewItemSnapshot,
  writeMapping,
} from './entities.ts';
import { recomputeStaleLinks } from './staleLinks.ts';

interface Loaded {
  readonly version: number;
  readonly snapshot: unknown;
  readonly actions: () => ActionState[];
  /** Apply a before-snapshot; returns the new row version. */
  readonly restore: (before: unknown) => number;
}

function load(tx: Tx, entityType: EntityType, entityId: string): Loaded | null {
  switch (entityType) {
    case 'review_item': {
      const item = tx.read.getReviewItem(Number(entityId));
      // Personal: another persona's item doesn't exist for this session (R2-11, INV-32).
      if (!item || item.personaId !== tx.actor) return null;
      return {
        version: item.version,
        snapshot: reviewItemSnapshot(item),
        actions: () => deriveImpact(tx.derive, item).allowedActions(tx.actor),
        restore: (before) => applyReviewItem(tx, item.id, before as ReviewItemSnapshot),
      };
    }
    case 'pr_link': {
      const link = tx.read.getLink(Number(entityId));
      const state = link ? deriveLink(tx.derive, link) : null;
      if (!link || !state) return null;
      return {
        version: link.version,
        snapshot: linkSnapshot(link),
        actions: () => state.allowedActions(tx.actor),
        restore: (before) => {
          let version = 0;
          if (before === null) tx.write.deleteLink(link.id); // undoing a hand-made link removes it
          else version = applyLink(tx, link.id, before as LinkSnapshot);
          recomputeStaleLinks(tx, { decisionId: link.decisionId });
          return before === null ? version : tx.read.getLink(link.id)!.version;
        },
      };
    }
    case 'decision': {
      const decision = tx.read.getDecision(entityId);
      if (!decision) return null;
      return {
        version: decision.version,
        snapshot: decisionSnapshot(decision),
        actions: () => deriveDecision(tx.derive, decision).allowedActions(tx.actor),
        restore: (before) => {
          const { createdVersionId: _kept, ...fields } = before as DecisionSnapshot;
          applyDecision(tx, decision.id, fields);
          recomputeStaleLinks(tx, { decisionId: decision.id });
          return tx.read.getDecision(decision.id)!.version;
        },
      };
    }
    case 'component': {
      const component = tx.read.getComponent(entityId);
      if (!component) return null;
      return {
        version: component.version,
        snapshot: mappingSnapshot(tx.read, component),
        actions: () => deriveMapping(tx.derive, component).allowedActions(tx.actor),
        restore: (before) => {
          // Undoing a create removes the mapping (soft); otherwise its content and status come back. A
          // content change is a material edit again: mapping_version only moves forward (V1-B).
          if (before === null) return tx.write.updateComponent(component.id, { removed_at: tx.now, updated_at: tx.now });
          return writeMapping(tx, component, before as MappingSnapshot);
        },
      };
    }
  }
}

export function undo(tx: Tx, input: { entityType: EntityType; entityId: string; expectedVersion: number }): { version: number; undoneEventId: number } {
  const entity = load(tx, input.entityType, input.entityId) ?? fail('NOT_FOUND', `No ${input.entityType} ${input.entityId}.`);
  const target = tx.read.latestUndoableEvent(input.entityType, input.entityId) ?? fail('NOT_FOUND', 'Nothing to undo.');
  if (target.actor !== tx.actor) {
    fail('CONFLICT', 'Someone else changed this after your action.', {
      version: entity.version,
      changedBy: personRef(tx.env, target.actor),
      changedAt: target.at,
      item: entity.snapshot,
    });
  }
  checkVersion(tx, input.entityType, input.entityId, entity.version, input.expectedVersion, entity.snapshot);
  // The same eligibility as the DTO: Undo back to an open state is always allowed; back to a resolved
  // state it waits for evidence (V1-C, INV-26).
  requireAction(entity.actions(), 'undo');
  const version = entity.restore(target.before);
  tx.audit(input.entityType, input.entityId, 'undo', entity.snapshot, target.before, target.id);
  return { version, undoneEventId: target.id };
}
