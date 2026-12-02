// The session cookie (design §11; R2-11): a signed httpOnly Secure SameSite=Lax cookie holding
// {persona?, admin?, epoch}. The persona always comes from here, never from a request body.
import { timingSafeEqual, createHash } from 'node:crypto';
import { sessionPayloadSchema, type SessionPayload } from '#shared/session.ts';
import type { FastifyReply, FastifyRequest } from 'fastify';

export const SESSION_COOKIE = 'caac_session';

/** Constant-time comparison of two secrets of any length (both are hashed to a fixed size first). */
export function secretsEqual(given: string, expected: string): boolean {
  const a = createHash('sha256').update(given, 'utf8').digest();
  const b = createHash('sha256').update(expected, 'utf8').digest();
  return timingSafeEqual(a, b);
}

export function readSession(request: FastifyRequest): SessionPayload | null {
  const raw = request.cookies[SESSION_COOKIE];
  if (raw === undefined) return null;
  const unsigned = request.unsignCookie(raw);
  if (!unsigned.valid || unsigned.value === null) return null;
  try {
    const parsed = sessionPayloadSchema.safeParse(JSON.parse(unsigned.value));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function writeSession(reply: FastifyReply, payload: SessionPayload): void {
  reply.setCookie(SESSION_COOKIE, JSON.stringify(payload), { signed: true, httpOnly: true, secure: true, sameSite: 'lax', path: '/' });
}

export function clearSession(reply: FastifyReply): void {
  reply.clearCookie(SESSION_COOKIE, { path: '/' });
}
