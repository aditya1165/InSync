// Reset (design §9 item 5; FR-EV-04, INV-18): increment the epoch, set mode, variant and study persona,
// mark running runs aborted, delete every `app` table and load the mode's baseline, in one transaction.
// After the commit, in the same synchronous call, the onReset hook aborts in-flight runs and clears the
// raw cache; the epoch fence already refuses any late write from them.
import type { Clock } from '#shared/clock.ts';
import type { AppMode, Variant } from '#shared/enums.ts';
import type { Store } from '../store/db.ts';
import { BaselineError, loadBaseline, parseBaseline } from '../store/seed.ts';
import { fail, runCommand, SYSTEM } from './core.ts';
import type { CommandResult } from './result.ts';

export function reset(store: Store, clock: Clock, input: { mode: AppMode; variant: Variant; studyPersonaId: string | null; expectedEpoch?: number }): CommandResult<{ epoch: number }> {
  const result = runCommand(store, clock, { actor: SYSTEM, epoch: input.expectedEpoch ?? null }, (tx) => {
    if (input.mode === 'live' && input.variant !== 'none') fail('VALIDATION', 'Planted errors are available in fixture mode.');
    if (input.studyPersonaId !== null && !tx.env.roster.personas.some((p) => p.id === input.studyPersonaId)) {
      fail('VALIDATION', `${input.studyPersonaId} is not a persona.`);
    }
    let baseline;
    try {
      baseline = parseBaseline(tx.env.loadBaseline(input.mode));
    } catch (err) {
      if (err instanceof BaselineError) fail('VALIDATION', err.message);
      throw err;
    }
    if (baseline.mode !== input.mode) fail('VALIDATION', `The ${input.mode} baseline says mode ${baseline.mode}.`);
    const epoch = tx.read.getSettings().epoch + 1;
    tx.write.abortRunningRuns(tx.now);
    tx.write.clearAppTables();
    tx.write.setSetting('mode', input.mode);
    tx.write.setSetting('variant', input.variant);
    tx.write.setSetting('reset_epoch', String(epoch));
    tx.write.setSetting('reset_at', tx.now);
    tx.write.setSetting('study_persona_id', input.studyPersonaId);
    try {
      loadBaseline(tx.write, baseline, tx.now);
    } catch (err) {
      if (err instanceof BaselineError) fail('VALIDATION', err.message);
      throw err;
    }
    return { epoch };
  });
  if (result.ok) store.env.onReset(result.value.epoch);
  return result;
}
