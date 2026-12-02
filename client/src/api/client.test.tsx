// The HTTP API client: paths, queries and bodies come from shared/routes.ts; responses are validated
// with the route schema; failures become ApiErrors carrying the server's error envelope.
import { describe, expect, it } from 'vitest';
import { buildPath, buildQuery, createHttpApi } from './client.ts';
import { ApiError } from './types.ts';

interface Seen {
  url: string;
  init: RequestInit;
}

function fakeFetch(status: number, body: unknown, seen: Seen[] = []): typeof fetch {
  return (async (url: string | URL | Request, init?: RequestInit) => {
    seen.push({ url: String(url), init: init ?? {} });
    return new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
}

const me = { persona: null, admin: false, epoch: 3, mode: 'fixture', studyLocked: false };

describe('HTTP API client', () => {
  it('fills path params and query strings', () => {
    expect(buildPath('/api/entities/:type/:id/undo', { type: 'review_item', id: '21' })).toBe('/api/entities/review_item/21/undo');
    expect(buildQuery({ tab: 'needs_review', type: undefined })).toBe('?tab=needs_review');
    expect(buildQuery({})).toBe('');
  });

  it('GETs a route and validates the response', async () => {
    const seen: Seen[] = [];
    const api = createHttpApi(fakeFetch(200, me, seen));
    expect(await api.call('me')).toEqual(me);
    expect(seen[0]?.url).toBe('/api/me');
    expect(seen[0]?.init.method).toBe('GET');
    expect(seen[0]?.init.body).toBeUndefined();
  });

  it('sends mutations as same-origin JSON', async () => {
    const seen: Seen[] = [];
    const api = createHttpApi(fakeFetch(200, me, seen));
    await api.call('login', { body: { accessCode: 'x' } });
    expect(seen[0]?.init.method).toBe('POST');
    expect(seen[0]?.init.credentials).toBe('same-origin');
    expect((seen[0]?.init.headers as Record<string, string>)['content-type']).toBe('application/json');
    expect(seen[0]?.init.body).toBe(JSON.stringify({ accessCode: 'x' }));
  });

  it('returns nothing for a 204 route', async () => {
    const api = createHttpApi(fakeFetch(204, undefined));
    expect(await api.call('logout')).toBeUndefined();
  });

  it('turns the error envelope into an ApiError (RESET, CHANGED with current)', async () => {
    const api = createHttpApi(fakeFetch(409, { error: { code: 'RESET', message: 'reset' } }));
    await expect(api.call('me')).rejects.toMatchObject({ code: 'RESET', status: 409 });
    const changed = createHttpApi(fakeFetch(409, { error: { code: 'CHANGED', message: 'changed', current: { version: 2, changedBy: null, changedAt: null, item: { a: 1 } } } }));
    const error = await changed.call('me').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).current?.item).toEqual({ a: 1 });
  });

  it('reports a network failure as NETWORK', async () => {
    const api = createHttpApi((async () => {
      throw new TypeError('offline');
    }) as typeof fetch);
    await expect(api.call('me')).rejects.toMatchObject({ code: 'NETWORK' });
  });

  it('rejects a response that breaks the contract', async () => {
    const api = createHttpApi(fakeFetch(200, { persona: 'nope' }));
    await expect(api.call('me')).rejects.toMatchObject({ code: 'BAD_RESPONSE' });
  });
});
