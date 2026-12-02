import type { Registrar } from '../types.ts';

export function registerHealthRoute({ define, deps }: Registrar): void {
  define('health', () => {
    let db: 'ok' | 'error' = 'ok';
    try {
      if (!deps.dbHealthy()) db = 'error';
    } catch {
      db = 'error';
    }
    // Token-expiry and revocation warnings are for the facilitator (admin state), not this public route.
    return { ok: db === 'ok', db, mode: deps.queries.getSettings().mode, warnings: [] };
  });
}
