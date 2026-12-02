// The error envelope (shared/errors.ts; design §8): every failure leaves http as {error: {code, message}} with
// the status the code maps to. Messages are written here, never taken from a library or a thrown value, so
// no request content can reach a response or a log.
import type { ErrorCode, ErrorCurrent } from '#shared/errors.ts';
import { ERROR_HTTP_STATUS } from '#shared/errors.ts';
import type { CommandResult } from '../commands/result.ts';

export class HttpError extends Error {
  readonly code: ErrorCode;
  readonly current: ErrorCurrent | undefined;
  constructor(code: ErrorCode, message: string, current?: ErrorCurrent) {
    super(message);
    this.code = code;
    this.current = current;
  }
  get status(): number {
    return ERROR_HTTP_STATUS[this.code];
  }
}

export const envelope = (code: ErrorCode, message: string, current?: ErrorCurrent) => ({ error: { code, message, ...(current ? { current } : {}) } });

/** The value of a successful command, or the HttpError its failure maps to. */
export function unwrap<T>(result: CommandResult<T>): T {
  if (result.ok) return result.value;
  throw new HttpError(result.code, result.message, result.current);
}
