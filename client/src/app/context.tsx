// App-wide context: the Api (HTTP or the typed fake), the poll interval, the session (me), the global
// RESET handling (§13.3 "Any save": full-screen reset) and a refresh signal for the queue badge.
import { createContext, useCallback, useContext } from 'react';
import type { Me } from '#shared/dto/session.ts';
import type { Api } from '../api/types.ts';
import { isApiError } from '../api/types.ts';

export interface AppContextValue {
  api: Api;
  pollMs: number;
  me: Me | null;
  setMe: (me: Me) => void;
  /** A save or read came back 409 RESET: show the full-screen reset (INV-17, §14.13). */
  markReset: () => void;
  /** Bumped after every save, so the queue badge and counts refresh (DR3-2). */
  revision: number;
  bump: () => void;
}

export const AppContext = createContext<AppContextValue | null>(null);

export function useApp(): AppContextValue {
  const value = useContext(AppContext);
  if (!value) throw new Error('useApp outside AppContext');
  return value;
}

export function useApi(): Api {
  return useApp().api;
}

/** Route a failure: RESET goes to the full-screen reset; everything else is returned to the caller. */
export function useErrorRouter(): (error: unknown) => boolean {
  const { markReset } = useApp();
  return useCallback(
    (error: unknown) => {
      if (isApiError(error, 'RESET')) {
        markReset();
        return true;
      }
      return false;
    },
    [markReset],
  );
}
