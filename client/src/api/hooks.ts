// Small data hooks: one load per dependency change (no data-fetching library, plan §5.2), and the run
// poll (about 400 ms, design §5 / D9; the interval comes from the app context so tests can shorten it).
import { useCallback, useEffect, useRef, useState } from 'react';
import type { RunSnapshot } from '#shared/dto/runs.ts';
import { useApp, useErrorRouter } from '../app/context.tsx';
import type { ApiError } from './types.ts';
import { isApiError } from './types.ts';

export interface Loaded<T> {
  data: T | null;
  error: ApiError | null;
  loading: boolean;
  reload: () => void;
  setData: (data: T | null) => void;
}

export function useLoad<T>(load: (() => Promise<T>) | null, deps: readonly unknown[]): Loaded<T> {
  const route = useErrorRouter();
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [loading, setLoading] = useState(load !== null);
  const [tick, setTick] = useState(0);
  const loadRef = useRef(load);
  loadRef.current = load;

  useEffect(() => {
    const fn = loadRef.current;
    if (!fn) {
      setLoading(false);
      return;
    }
    let live = true;
    setLoading(true);
    setError(null);
    fn().then(
      (value) => {
        if (!live) return;
        setData(value);
        setLoading(false);
      },
      (e: unknown) => {
        if (!live) return;
        if (!route(e)) setError(isApiError(e) ? e : null);
        setLoading(false);
      },
    );
    return () => {
      live = false;
    };
  }, [...deps, tick]);

  const reload = useCallback(() => setTick((n) => n + 1), []);
  return { data, error, loading, reload, setData };
}

export type PollState = { status: 'idle' } | { status: 'polling' | 'done'; snapshot: RunSnapshot | null } | { status: 'lost' } | { status: 'error'; error: ApiError };

/**
 * Poll GET /api/runs/:id until the run is no longer running. A 404 means the run was lost (a restart,
 * design §5): the caller offers Retry. Each snapshot is handed to `onSnapshot`.
 */
export function usePolledRun(runId: string | null, onSnapshot?: (snapshot: RunSnapshot) => void, retry = 0): PollState {
  const { api, pollMs } = useApp();
  const route = useErrorRouter();
  const [state, setState] = useState<PollState>({ status: 'idle' });
  const callback = useRef(onSnapshot);
  callback.current = onSnapshot;

  useEffect(() => {
    if (!runId) {
      setState({ status: 'idle' });
      return;
    }
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    setState({ status: 'polling', snapshot: null });
    const tick = async () => {
      try {
        const snapshot = await api.call('run', { params: { id: runId } });
        if (!live) return;
        callback.current?.(snapshot);
        const running = snapshot.status === 'running';
        setState({ status: running ? 'polling' : 'done', snapshot });
        if (running) timer = setTimeout(tick, pollMs);
      } catch (e) {
        if (!live) return;
        if (isApiError(e, 'NOT_FOUND')) setState({ status: 'lost' });
        else if (!route(e) && isApiError(e)) setState({ status: 'error', error: e });
      }
    };
    void tick();
    return () => {
      live = false;
      if (timer) clearTimeout(timer);
    };
  }, [api, pollMs, runId, route, retry]);

  return state;
}
