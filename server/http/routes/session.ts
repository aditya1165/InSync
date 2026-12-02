// Session and identity routes (FR-ID-01…03; D10, UD-16). The persona comes from the signed cookie, never from
// a request body; a study session has one locked persona, enforced here.
import type { Me } from '#shared/dto/session.ts';
import type { SessionPayload } from '#shared/session.ts';
import type { Registrar } from '../types.ts';
import { HttpError } from '../errors.ts';
import { clearSession, secretsEqual, writeSession } from '../session.ts';

export function meFor(deps: Registrar['deps'], session: SessionPayload | null, settings: ReturnType<Registrar['deps']['queries']['getSettings']>): Me {
  const persona = session?.persona === undefined ? null : (deps.config.roster.personas.find((p) => p.id === session.persona) ?? null);
  return { persona, admin: session?.admin === true, epoch: settings.epoch, mode: settings.mode, studyLocked: settings.studyPersonaId !== null };
}

export function registerSessionRoutes({ define, deps }: Registrar): void {
  const { config, queries } = deps;

  define('login', ({ body, reply }) => {
    if (!secretsEqual((body as { accessCode: string }).accessCode, config.accessCode)) throw new HttpError('UNAUTHENTICATED', 'That access code is not right.');
    const settings = queries.getSettings();
    // A fresh study session gets its locked persona (D10).
    const session: SessionPayload = { epoch: settings.epoch, studySessionId: randomUUID(), ...(settings.studyPersonaId !== null ? { persona: settings.studyPersonaId } : {}) };
    writeSession(reply, session);
    return meFor(deps, session, settings);
  });

  define('personas', () => ({ personas: config.roster.personas.map(({ id, displayName, role }) => ({ id, displayName, role })), lockedPersonaId: queries.getSettings().studyPersonaId }));

  define('selectPersona', ({ body, session, reply }) => {
    const { personaId } = body as { personaId: string };
    const settings = queries.getSettings();
    if (!config.roster.personas.some((p) => p.id === personaId)) throw new HttpError('VALIDATION', 'That is not a persona.');
    if (settings.studyPersonaId !== null && settings.studyPersonaId !== personaId) throw new HttpError('FORBIDDEN', 'The facilitator set the persona for this session.');
    const fresh = session?.epoch === settings.epoch;
    const next: SessionPayload = { persona: personaId, epoch: settings.epoch, studySessionId: (fresh && session?.studySessionId) || randomUUID(), ...(fresh && session?.admin === true ? { admin: true } : {}) };
    writeSession(reply, next);
    return meFor(deps, next, settings);
  });

  define('me', ({ session }) => meFor(deps, session, queries.getSettings()));

  define('logout', ({ reply }) => {
    clearSession(reply);
  });
}
import { randomUUID } from 'node:crypto';
