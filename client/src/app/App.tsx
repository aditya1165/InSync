// The app: session gate (access code → persona, W1), the full-screen reset (§13.3 "Any save"), the
// hidden Facilitator route (W6), and the four screens inside the shell. The router is supplied by the
// caller (BrowserRouter in main.tsx, MemoryRouter in tests).
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router';
import type { Me } from '#shared/dto/session.ts';
import type { Api } from '../api/types.ts';
import { isApiError } from '../api/types.ts';
import { LiveRegionProvider } from '../components/LiveRegion.tsx';
import { CatchUp } from '../screens/CatchUp.tsx';
import { Decisions } from '../screens/Decisions.tsx';
import { Dependencies } from '../screens/Dependencies.tsx';
import { AccessCode, PersonaPicker } from '../screens/Enter.tsx';
import { Facilitator } from '../screens/Facilitator.tsx';
import { ReviewQueue } from '../screens/ReviewQueue.tsx';
import type { AppContextValue } from './context.tsx';
import { AppContext } from './context.tsx';
import { Shell } from './Shell.tsx';

type Phase = 'loading' | 'signed_out' | 'ready';

export function App({ api, pollMs = 400 }: { api: Api; pollMs?: number }) {
  const [phase, setPhase] = useState<Phase>('loading');
  const [me, setMeState] = useState<Me | null>(null);
  const [reset, setReset] = useState(false);
  const [revision, setRevision] = useState(0);
  const location = useLocation();
  const navigate = useNavigate();

  const loadMe = useCallback(() => {
    api.call('me').then(
      (value) => {
        setMeState(value);
        setPhase('ready');
      },
      (error: unknown) => {
        if (isApiError(error, 'RESET')) setReset(true);
        setPhase('signed_out');
      },
    );
  }, [api]);

  useEffect(loadMe, [loadMe]);

  const setMe = useCallback((value: Me) => {
    setMeState(value);
    setPhase('ready');
  }, []);
  const markReset = useCallback(() => setReset(true), []);
  const bump = useCallback(() => setRevision((n) => n + 1), []);
  const value = useMemo<AppContextValue>(() => ({ api, pollMs, me, setMe, markReset, revision, bump }), [api, pollMs, me, setMe, markReset, revision, bump]);

  let content;
  if (phase === 'loading') content = null;
  else if (reset)
    content = (
      <PersonaPicker
        heading="session.reset"
        onChosen={(next) => {
          setMe(next);
          setReset(false);
          bump();
          navigate('/catchup');
        }}
      />
    );
  else if (phase === 'signed_out') content = <AccessCode onSignedIn={setMe} />;
  else if (location.pathname === '/facilitator') content = <Facilitator />;
  else if (!me?.persona) content = <PersonaPicker heading="enter.choose_persona" onChosen={setMe} />;
  else
    content = (
      <Shell>
        <Routes>
          <Route path="/catchup" element={<CatchUp />} />
          <Route path="/decisions" element={<Decisions />} />
          <Route path="/review-queue" element={<ReviewQueue />} />
          <Route path="/dependencies" element={<Dependencies />} />
          <Route path="*" element={<Navigate to="/catchup" replace />} />
        </Routes>
      </Shell>
    );

  return (
    <AppContext.Provider value={value}>
      <LiveRegionProvider>{content}</LiveRegionProvider>
    </AppContext.Provider>
  );
}
