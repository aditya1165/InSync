// The hidden Facilitator route (W6; FR-EV-02…06; D10, UD-16; A-9): the admin code, then mode (Fixture
// only in Increment 1), planted-error variant, study persona and reset; log export is a Should.
import { useEffect, useId, useState } from 'react';
import type { AdminState } from '#shared/dto/admin.ts';
import type { Persona } from '#shared/dto/session.ts';
import type { AppMode, Variant } from '#shared/enums.ts';
import { VARIANTS } from '#shared/enums.ts';
import { useApp, useErrorRouter } from '../app/context.tsx';
import { isApiError } from '../api/types.ts';
import { Button } from '../components/Button.tsx';
import { useAnnounce } from '../components/LiveRegion.tsx';
import { t, tk } from '../lib/text.ts';

export function Facilitator() {
  const { api } = useApp();
  const route = useErrorRouter();
  const [state, setState] = useState<AdminState | null>(null);
  const [needsCode, setNeedsCode] = useState(false);

  useEffect(() => {
    let live = true;
    api.call('adminState').then(
      (s) => live && setState(s),
      (error: unknown) => {
        if (!live || route(error)) return;
        setNeedsCode(isApiError(error, 'FORBIDDEN') || isApiError(error, 'UNAUTHENTICATED'));
      },
    );
    return () => {
      live = false;
    };
  }, [api, route]);

  return (
    <main className="center facilitator">
      {state ? <Panel initial={state} /> : needsCode ? <AdminCode onDone={setState} /> : null}
    </main>
  );
}

function AdminCode({ onDone }: { onDone: (state: AdminState) => void }) {
  const { api } = useApp();
  const [code, setCode] = useState('');
  const [failed, setFailed] = useState(false);
  return (
    <form
      className="form"
      onSubmit={(event) => {
        event.preventDefault();
        if (!code) return;
        api.call('adminLogin', { body: { adminCode: code } }).then(onDone, () => setFailed(true));
      }}
    >
      <h1>{t('admin.code')}</h1>
      <label className="field">
        {t('admin.code')}
        <input type="password" autoComplete="off" value={code} onChange={(e) => setCode(e.target.value)} aria-invalid={failed ? 'true' : undefined} />
      </label>
      {failed ? <p role="alert">{t('enter.invalid_code')}</p> : null}
      <Button type="submit" variant="primary">
        {t('enter.continue')}
      </Button>
    </form>
  );
}

function Panel({ initial }: { initial: AdminState }) {
  const { api, bump } = useApp();
  const route = useErrorRouter();
  const announce = useAnnounce();
  const modeLegend = useId();
  const [state, setState] = useState(initial);
  const [mode, setMode] = useState<AppMode>(initial.mode);
  const [variant, setVariant] = useState<Variant>(initial.variant);
  const [persona, setPersona] = useState(initial.studyPersonaId ?? '');
  const [personas, setPersonas] = useState<Persona[]>([]);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    api.call('personas').then(
      (r) => setPersonas(r.personas),
      () => {},
    );
  }, [api]);

  const reset = () => {
    setBusy(true);
    setFailed(false);
    api.call('adminReset', { body: { mode, variant, studyPersonaId: persona || null } }).then(
      (next) => {
        setBusy(false);
        setState(next);
        announce(t('stage.done'));
        bump();
      },
      (error: unknown) => {
        setBusy(false);
        if (!route(error)) setFailed(true);
      },
    );
  };

  return (
    <div className="stack">
      <h1>{t('admin.reset')}</h1>
      <fieldset role="radiogroup" aria-labelledby={modeLegend} className="form">
        <legend id={modeLegend}>{t('admin.mode')}</legend>
        <div className="radio-row">
          {state.availableModes.map((m) => (
            <label key={m}>
              <input type="radio" name="mode" value={m} checked={mode === m} onChange={() => {
                setMode(m);
                if (m === 'live') setVariant('none');
              }} /> {tk(`admin.mode.${m}`)}
            </label>
          ))}
        </div>
      </fieldset>
      <label className="field">
        {t('admin.variant')}
        <select value={variant} disabled={mode === 'live'} onChange={(e) => setVariant(e.target.value as Variant)}>
          {VARIANTS.map((v) => (
            <option key={v} value={v}>
              {tk(`admin.variant.${v}`)}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        {t('admin.study_persona')}
        <select value={persona} onChange={(e) => setPersona(e.target.value)}>
          <option value="">{t('admin.variant.none')}</option>
          {personas.map((p) => (
            <option key={p.id} value={p.id}>{`${p.displayName} · ${p.role}`}</option>
          ))}
        </select>
      </label>
      <span className="chips">
        <Button variant="primary" busy={busy} onClick={reset}>
          {t('admin.reset')}
        </Button>
        <a className="btn btn--quiet" href="/api/admin/study-log.csv" download>
          {t('admin.export_log')}
        </a>
      </span>
      {failed ? <p role="alert">{t('save.network')}</p> : null}
      {state.warnings.length > 0 ? (
        <ul className="small">
          {state.warnings.map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
