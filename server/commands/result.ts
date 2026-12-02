// What every command returns. http maps a failure to the error envelope (shared/errors.ts).
import type { ErrorCode, ErrorCurrent } from '#shared/errors.ts';

export type CommandFailureCode = Extract<
  ErrorCode,
  'RESET' | 'CHANGED' | 'CONFLICT' | 'NOT_FOUND' | 'EVIDENCE_UNAVAILABLE' | 'VALIDATION' | 'FORBIDDEN' | 'BUDGET_EXHAUSTED'
>;

export type CommandResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly code: CommandFailureCode; readonly message: string; readonly current?: ErrorCurrent };

/** Thrown by a stub until its WP implements it. */
export function notImplemented(what: string, wp: string): never {
  throw new Error(`${what} is not implemented yet (${wp})`);
}
