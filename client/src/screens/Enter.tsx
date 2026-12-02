// Enter (W1, D10): the access-code form, then the persona picker. In a study session the facilitator's
// persona is shown read-only (UD-16); the server enforces it. The persona picker also serves the
// full-screen reset ("This session was reset by the facilitator. Pick a persona to continue.").
import { useEffect, useId, useState } from 'react';
import type { FormEvent } from 'react';
import type { Me, Persona } from '#shared/dto/session.ts';
import { label } from '#shared/vocabulary.ts';
import { useApi } from '../app/context.tsx';
import { isApiError } from '../api/types.ts';
import { Button } from '../components/Button.tsx';
import { StatusChip } from '../components/StatusChip.tsx';
import { t, tk } from '../lib/text.ts';

export function AccessCode({ onSignedIn }: { onSignedIn: (me: Me) => void }) {
  const api = useApi();
  const headingId = useId();
  const [code, setCode] = useState('');
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!code) return;
    setBusy(true);
    api.call('login', { body: { accessCode: code } }).then(
      (me) => {
        setBusy(false);
        onSignedIn(me);
      },
      () => {
        setBusy(false);
        setFailed(true);
      },
    );
  };
  return (
    <main className="center">
      <form className="form" onSubmit={submit}>
        <h1 id={headingId}>{t('enter.access_code')}</h1>
        <input aria-labelledby={headingId} type="password" autoComplete="off" value={code} onChange={(e) => setCode(e.target.value)} aria-invalid={failed ? 'true' : undefined} />
        {failed ? <p role="alert">{t('enter.invalid_code')}</p> : null}
        <Button type="submit" variant="primary" busy={busy}>
          {t('enter.continue')}
        </Button>
      </form>
    </main>
  );
}

export function PersonaPicker({ heading, onChosen }: { heading: 'enter.choose_persona' | 'session.reset'; onChosen: (me: Me) => void }) {
  const api = useApi();
  const [personas, setPersonas] = useState<Persona[] | null>(null);
  const [locked, setLocked] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    api.call('personas').then(
      (r) => {
        if (!live) return;
        setPersonas(r.personas);
        setLocked(r.lockedPersonaId);
      },
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
  }, [api]);

  const choose = (id: string) => {
    setBusy(id);
    api.call('selectPersona', { body: { personaId: id } }).then(onChosen, (error: unknown) => {
      setBusy(null);
      setFailed(isApiError(error));
    });
  };

  const lockedPersona = locked ? personas?.find((p) => p.id === locked) : undefined;
  return (
    <main className="center">
      <h1>{tk(heading)}</h1>
      {lockedPersona ? (
        <div className="stack">
          <p>
            <strong>{lockedPersona.displayName}</strong> · {lockedPersona.role}
          </p>
          <span>
            <StatusChip label={label('session.persona_locked')} />
          </span>
          <Button variant="primary" busy={busy !== null} onClick={() => choose(lockedPersona.id)}>
            {t('enter.continue')}
          </Button>
        </div>
      ) : (
        <ul className="stack">
          {(personas ?? []).map((p) => (
            <li key={p.id}>
              <Button busy={busy === p.id} onClick={() => choose(p.id)}>
                {`${p.displayName} · ${p.role}`}
              </Button>
            </li>
          ))}
        </ul>
      )}
      {failed ? <p role="alert">{t('save.network')}</p> : null}
    </main>
  );
}
