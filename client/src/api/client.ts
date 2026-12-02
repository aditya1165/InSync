// The HTTP implementation of `Api`: same-origin JSON under /api (design §8). Paths, methods and
// response schemas come from shared/routes.ts; every response is validated with its route's schema, and
// every failure becomes an ApiError carrying the server's error envelope (RESET, CHANGED, CONFLICT…).
import type { z } from 'zod';
import { errorEnvelopeSchema } from '#shared/errors.ts';
import { ROUTES } from '#shared/routes.ts';
import type { Api, CallArgs, RequestOf, ResponseOf, RouteName } from './types.ts';
import { ApiError } from './types.ts';

/** Fill `:name` path segments from the request's params. */
export function buildPath(path: string, params: Record<string, unknown> | undefined): string {
  return path.replace(/:([A-Za-z]+)/g, (_, name: string) => {
    const value = params?.[name];
    if (value === undefined || value === null) throw new Error(`buildPath: ${path} needs :${name}`);
    return encodeURIComponent(String(value));
  });
}

export function buildQuery(query: Record<string, unknown> | undefined): string {
  if (!query) return '';
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== null) search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : '';
}

export function createHttpApi(fetchImpl: typeof fetch = (input, init) => globalThis.fetch(input, init)): Api {
  return {
    async call<R extends RouteName>(route: R, ...args: CallArgs<R>): Promise<ResponseOf<R>> {
      const spec = ROUTES[route];
      const request = (args[0] ?? {}) as RequestOf<R> & { params?: Record<string, unknown>; query?: Record<string, unknown>; body?: unknown };
      const url = buildPath(spec.path, request.params) + buildQuery(request.query);
      const init: RequestInit = { method: spec.method, credentials: 'same-origin', headers: { accept: 'application/json' } };
      // Mutations always send JSON: the server requires a JSON content type on them (PC §4.12).
      if (request.body !== undefined || spec.mutation) {
        init.headers = { accept: 'application/json', 'content-type': 'application/json' };
        init.body = JSON.stringify(request.body ?? {});
      }

      let response: Response;
      try {
        response = await fetchImpl(url, init);
      } catch (error) {
        throw new ApiError('NETWORK', 0, error instanceof Error ? error.message : 'network error');
      }

      if (!response.ok) throw await toApiError(response);

      const schema = spec.response.schema;
      if (schema === 'empty' || response.status === 204) return undefined as ResponseOf<R>;
      if (schema === 'csv') return (await response.text()) as ResponseOf<R>;
      let json: unknown;
      try {
        json = await response.json();
      } catch {
        throw new ApiError('BAD_RESPONSE', response.status, `${route}: response is not JSON`);
      }
      const parsed = (schema as z.ZodType).safeParse(json);
      if (!parsed.success) throw new ApiError('BAD_RESPONSE', response.status, `${route}: ${parsed.error.message}`);
      return parsed.data as ResponseOf<R>;
    },
  };
}

async function toApiError(response: Response): Promise<ApiError> {
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    // not an error envelope: a proxy or a crashed server
  }
  const envelope = errorEnvelopeSchema.safeParse(body);
  if (envelope.success) {
    const { code, message, current } = envelope.data.error;
    return new ApiError(code, response.status, message, current);
  }
  return new ApiError('NETWORK', response.status, `HTTP ${response.status}`);
}
