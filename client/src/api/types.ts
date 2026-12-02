// The client's API contract, derived from the frozen route table (shared/routes.ts) and DTOs
// (shared/dto/*). Both the HTTP client and the typed fake implement `Api`, so screens never know which
// one they talk to (plan §12, build step 1).
import type { z } from 'zod';
import type { ErrorCode, ErrorCurrent } from '#shared/errors.ts';
import type { ROUTES, RouteName } from '#shared/routes.ts';

export type { RouteName };

type Spec<R extends RouteName> = (typeof ROUTES)[R];
type Part = 'params' | 'query' | 'body';

/** One request part: required when the route declares its schema, absent otherwise. */
type RequestPart<R extends RouteName, K extends Part> =
  Spec<R> extends { readonly [P in K]: infer S extends z.ZodType }
    ? { readonly [P in K]: K extends 'params' ? z.output<S> : z.input<S> }
    : { readonly [P in K]?: undefined };

export type RequestOf<R extends RouteName> = RequestPart<R, 'params'> & RequestPart<R, 'query'> & RequestPart<R, 'body'>;

type ResponseSchema<R extends RouteName> = Spec<R>['response']['schema'];
export type ResponseOf<R extends RouteName> =
  ResponseSchema<R> extends z.ZodType ? z.output<ResponseSchema<R>> : ResponseSchema<R> extends 'csv' ? string : void;

/** Routes whose request has no required part can be called without one. */
export type CallArgs<R extends RouteName> = Record<string, never> extends RequestOf<R> ? [request?: RequestOf<R>] : [request: RequestOf<R>];

export interface Api {
  call<R extends RouteName>(route: R, ...args: CallArgs<R>): Promise<ResponseOf<R>>;
}

/** Server error codes plus the two the client itself detects. */
export type ClientErrorCode = ErrorCode | 'NETWORK' | 'BAD_RESPONSE';

export class ApiError extends Error {
  readonly code: ClientErrorCode;
  readonly status: number;
  readonly current: ErrorCurrent | undefined;

  constructor(code: ClientErrorCode, status: number, message: string, current?: ErrorCurrent) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
    this.current = current;
  }
}

export function isApiError(error: unknown, code?: ClientErrorCode): error is ApiError {
  return error instanceof ApiError && (code === undefined || error.code === code);
}
