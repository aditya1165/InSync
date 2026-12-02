// The command core (design §9 items 1–2, INV-12, INV-17): every command runs through runCommand, which
// opens one transaction, applies the epoch fence, runs the command body with the read and write
// repositories, and commits its audit rows with the mutation. A failure throws CommandFailure inside the
// transaction, so nothing the body wrote survives, and comes back as a CommandResult failure.
import type { Clock } from '#shared/clock.ts';
import type { ActionState } from '#shared/dto/common.ts';
import type { ItemAction } from '#shared/enums.ts';
import type { ErrorCurrent } from '#shared/errors.ts';
import type { Store } from '../store/db.ts';
import type { StoreEnv } from '../store/env.ts';
import type { DeriveContext } from '../store/itemState.ts';
import { createReadRepo, SYSTEM, type ReadRepo } from '../store/repos/read.ts';
import { createWriteRepo, type WriteRepo } from '../store/repos/write.ts';
import { transact } from '../store/tx.ts';
import type { CommandFailureCode, CommandResult } from './result.ts';
import { RULES } from './rules.ts';

export { SYSTEM };

export class CommandFailure extends Error {
  override readonly name = 'CommandFailure';
  readonly code: CommandFailureCode;
  readonly current: ErrorCurrent | undefined;
  constructor(code: CommandFailureCode, message: string, current?: ErrorCurrent) {
    super(message);
    this.code = code;
    this.current = current;
  }
}

export function fail(code: CommandFailureCode, message: string, current?: ErrorCurrent): never {
  throw new CommandFailure(code, message, current);
}

export interface Tx {
  readonly read: ReadRepo;
  readonly write: WriteRepo;
  readonly env: StoreEnv;
  /** The command's single "now" (one clock read per transaction). */
  readonly now: string;
  /** A persona ID, or 'system'. */
  readonly actor: string;
  /** Derived item state through the same rules/ functions item DTOs use (INV-26). */
  readonly derive: DeriveContext;
  /** One audit row in this transaction (INV-12), by the command's actor. Returns its ID. */
  audit(entityType: string, entityId: string, action: string, before: unknown, after: unknown, undoesEventId?: number | null): number;
  /** An audit row for a system effect of a human command (a link recomputed to Stale, say). */
  systemAudit(entityType: string, entityId: string, action: string, before: unknown, after: unknown): number;
}

export interface CommandOptions {
  readonly actor: string;
  /** The epoch the caller echoes; null only for commands outside the fence (reset, spend). */
  readonly epoch: number | null;
}

export function runCommand<T>(store: Store, clock: Clock, opts: CommandOptions, body: (tx: Tx) => T): CommandResult<T> {
  const read = createReadRepo(store.db);
  const write = createWriteRepo(store.db);
  try {
    const value = transact(store.db, () => {
      const now = clock.now();
      if (opts.epoch !== null) {
        const current = read.getSettings().epoch;
        if (opts.epoch !== current) fail('RESET', `The app was reset (epoch ${current}); this request was made under epoch ${opts.epoch}.`);
      }
      const tx: Tx = {
        read,
        write,
        env: store.env,
        now,
        actor: opts.actor,
        derive: { read, rules: RULES, now, ttlMinutes: store.env.limits.evidence.ttlMinutes },
        audit: (entityType, entityId, action, before, after, undoesEventId = null) =>
          write.insertAudit({ at: now, actor: opts.actor, entityType, entityId, action, before, after, undoesEventId }),
        systemAudit: (entityType, entityId, action, before, after) =>
          write.insertAudit({ at: now, actor: SYSTEM, entityType, entityId, action, before, after, undoesEventId: null }),
      };
      return body(tx);
    });
    return { ok: true, value };
  } catch (err) {
    if (err instanceof CommandFailure) {
      return err.current === undefined
        ? { ok: false, code: err.code, message: err.message }
        : { ok: false, code: err.code, message: err.message, current: err.current };
    }
    throw err;
  }
}

/** A person as shown in a 409: the roster's display name for a persona ID. */
export function personRef(env: StoreEnv, personaId: string): { personaId: string; displayName: string } {
  return { personaId, displayName: env.roster.personas.find((p) => p.id === personaId)?.displayName ?? personaId };
}

/**
 * The `current` of a 409: the row as it is now, and who changed it last and when ("<name> changed this at
 * <time>. Reloaded.", design §13.3). A system change (an AI re-read) has no person.
 */
export function currentOf(tx: Tx, entityType: string, entityId: string, version: number | null, item: unknown): ErrorCurrent {
  const last = tx.read.latestAudit(entityType, entityId);
  const byPerson = last !== null && last.actor !== SYSTEM;
  return {
    version,
    changedBy: byPerson ? personRef(tx.env, last.actor) : null,
    changedAt: last?.at ?? null,
    item,
  };
}

/**
 * Eligibility (design §9 item 9, INV-26): the action must be offered by allowedActions, computed from the
 * same derived state as the item DTO; offered but disabled means the evidence isn't available.
 */
export function requireAction(actions: readonly ActionState[], action: ItemAction, option?: string): void {
  const entry = actions.find((a) => a.action === action);
  if (!entry) fail('VALIDATION', `${action} is not allowed in this state.`);
  if (!entry.enabled) {
    fail('EVIDENCE_UNAVAILABLE', entry.reason === 'checking_evidence' ? 'Checking evidence: the last check is older than the TTL.' : 'Evidence unavailable: retry first.');
  }
  if (option !== undefined && !(entry.options as readonly string[] | null)?.includes(option)) fail('VALIDATION', `${option} is not offered for ${action} in this state.`);
}

/** Optimistic concurrency: a stale `expectedVersion` gets 409 CONFLICT with the current state. */
export function checkVersion(tx: Tx, entityType: string, entityId: string, version: number, expected: number, item: unknown): void {
  if (version !== expected) {
    fail('CONFLICT', `${entityType} ${entityId} is at version ${version}, not ${expected}.`, currentOf(tx, entityType, entityId, version, item));
  }
}
