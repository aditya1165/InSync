// Facilitator routes (W6; FR-EV-02…05; TB4): a separate admin claim on the same cookie.
import { randomUUID } from 'node:crypto';
import type { SessionPayload } from '#shared/session.ts';
import type { Registrar } from '../types.ts';
import { HttpError, unwrap } from '../errors.ts';
import { secretsEqual, writeSession } from '../session.ts';

export function registerAdminRoutes({ define, deps }: Registrar): void {
  const { config, queries, admin } = deps;

  define('adminLogin', ({ body, session, reply }) => {
    if (!secretsEqual((body as { adminCode: string }).adminCode, config.adminCode)) throw new HttpError('UNAUTHENTICATED', 'That facilitator code is not right.');
    const settings = queries.getSettings();
    // A session from before a reset keeps no persona: the claim does not revive it.
    const fresh = session !== null && session.epoch === settings.epoch;
    const next: SessionPayload = { epoch: settings.epoch, admin: true, studySessionId: (fresh && session.studySessionId) || randomUUID(), ...(fresh && session.persona !== undefined ? { persona: session.persona } : {}) };
    writeSession(reply, next);
    return queries.getAdminState();
  });

  define('adminState', () => queries.getAdminState());

  define('adminReset', ({ body, reply, session }) => {
    const input = body as { mode: 'fixture' | 'live'; variant: 'none' | '5a' | '5b'; studyPersonaId: string | null };
    const { epoch } = unwrap(admin.reset({ ...input, expectedEpoch: session!.epoch }));
    const settings = queries.getSettings();
    // The facilitator's own session moves to the new epoch, locked to the study persona if one was set.
    writeSession(reply, { epoch, admin: true, studySessionId: randomUUID(), ...(settings.studyPersonaId !== null ? { persona: settings.studyPersonaId } : {}) });
    return queries.getAdminState();
  });

  define('adminMetrics', () => queries.getAdminMetrics());
  define('studyLog', () => {
    const row = (columns: string[]) => columns.map((value) => '"' + value.replaceAll('"', '""') + '"').join(',');
    return ['at,session_id,persona_id,event,subject_ids', ...queries.listStudyEvents().map((event) =>
      row([event.at, event.sessionId, event.personaId, event.event, event.subjectIds]))].join('\n') + '\n';
  });
}
