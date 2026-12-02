// SM-5 Dependency mapping. RA §4 SM-5 + UD-21 (a material edit makes a verified mapping Not verified),
// V1-B (verify/unverify re-queue nothing), K-2 (an outdated mapping never counts as verified).
// A head that can't be inspected keeps the status (V-25): no transition.
import { MAPPING_SM_STATES, type MappingSmState } from '#shared/enums.ts';
import type { StateMachine } from './types.ts';

export const SM5_EVENTS = ['added', 'verify', 'unverify', 'path_missing_at_head', 'material_edit', 'rename', 'remove', 'undo'] as const;
export type Sm5Event = (typeof SM5_EVENTS)[number];

const LIVE: readonly MappingSmState[] = ['not_verified', 'verified', 'outdated'];

export const SM5: StateMachine<MappingSmState, Sm5Event> = {
  id: 'SM-5',
  states: MAPPING_SM_STATES,
  events: SM5_EVENTS,
  guards: [],
  transitions: [
    { from: null, event: 'added', actor: 'member', to: 'not_verified', source: 'SM-5 "Added or seeded"' },
    { from: 'not_verified', event: 'verify', actor: 'member', to: 'verified', source: 'SM-5' },
    { from: 'verified', event: 'unverify', actor: 'member', to: 'not_verified', source: 'V1-B' },
    { from: 'verified', event: 'path_missing_at_head', actor: 'system', to: 'outdated', source: 'SM-5 (positive evidence, V-25)' },
    ...LIVE.map((s) => ({ from: s, event: 'material_edit' as const, actor: 'member' as const, to: 'not_verified' as const, source: 'SM-5 (UD-21); design §4 mapping_version' })),
    // Renaming changes no path, endpoint or response identifier: not material, status kept (V1-B).
    ...LIVE.map((s) => ({ from: s, event: 'rename' as const, actor: 'member' as const, to: s, source: 'V1-B (non-material edit)' })),
    ...LIVE.map((s) => ({ from: s, event: 'remove' as const, actor: 'member' as const, to: 'removed' as const, source: 'SM-5 (soft, undoable)' })),
    ...MAPPING_SM_STATES.map((s) => ({ from: s, event: 'undo' as const, actor: 'member' as const, to: 'previous' as const, source: 'SM-5 "Removed (can be undone)"; D10' })),
  ],
};
