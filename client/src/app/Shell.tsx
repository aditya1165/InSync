// The shell (D7, D9): the `</>` mark, the navigation in the approved order with fixed Lucide icons, the
// Review queue badge (= Needs review, DR3-2), the persona chip (read-only in study sessions, D10), and
// the main landmark. UI re-skin (docs/plans/ui-reskin-option1.md): the template sidebar with a theme
// switch, and a top bar with the breadcrumb and the mode pill.
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router';
import type { Persona } from '#shared/dto/session.ts';
import { label } from '#shared/vocabulary.ts';
import type { VocabularyKey } from '#shared/vocabulary.ts';
import { Icon } from '../components/Icon.tsx';
import type { LayoutIcon } from '../components/Icon.tsx';
import { StatusChip } from '../components/StatusChip.tsx';
import { tk, t } from '../lib/text.ts';
import { useApp, useErrorRouter } from './context.tsx';
import { useTheme } from './theme.ts';

// InSync layout: My work and Team activity first; the CAAC review and setup screens follow.
const NAV: Array<{ to: string; key: VocabularyKey; icon: 'git-merge' | 'list-checks' | 'network' | LayoutIcon }> = [
  { to: '/my-work', key: 'nav.my_work', icon: 'my-work' },
  { to: '/team-activity', key: 'nav.team_activity', icon: 'team-activity' },
  { to: '/decisions', key: 'nav.decisions', icon: 'git-merge' },
  { to: '/review-queue', key: 'nav.review_queue', icon: 'list-checks' },
  { to: '/dependencies', key: 'nav.dependencies', icon: 'network' },
];

export function Shell({ children }: { children: ReactNode }) {
  const { api, revision, me } = useApp();
  const location = useLocation();
  const [badge, setBadge] = useState<number | null>(null);

  useEffect(() => {
    let live = true;
    api.call('reviewQueue', { query: { tab: 'needs_review', type: 'all' } }).then(
      (r) => live && setBadge(r.counts.needs_review.all),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [api, revision, location.pathname]);

  const current = NAV.find((item) => location.pathname.startsWith(item.to));
  return (
    <div className="shell">
      <header className="sidebar">
        <div className="sidebar__inner">
          <div className="brand">
            <span className="brand__mark" data-brand-mark>
              <Icon name="code-xml" size={20} />
            </span>
            <span className="brand__name">{t('shell.product')}</span>
          </div>
          <p className="sidebar__label">{t('shell.workspace')}</p>
          <nav className="nav">
            {NAV.map((item) => (
              <NavLink key={item.to} to={item.to}>
                <Icon name={item.icon} size={20} />
                <span>{tk(item.key)}</span>
                {item.to === '/review-queue' && badge ? (
                  <>
                    {' '}
                    <span className="badge">{badge}</span>
                  </>
                ) : null}
              </NavLink>
            ))}
          </nav>
          <div className="sidebar__spacer" />
          <ThemeSwitch />
          <PersonaChip />
        </div>
      </header>
      <main className="shell__body">
        <div className="topbar">
          <span className="crumbs">
            <span>{t('shell.workspace')}</span>
            {current ? (
              <>
                <span className="crumbs__sep" aria-hidden="true" />
                <strong>{tk(current.key)}</strong>
              </>
            ) : null}
          </span>
          {me ? (
            <span className="mode-pill">
              <span className="mode-pill__dot" aria-hidden="true" />
              {t(me.mode === 'live' ? 'shell.mode_live' : 'shell.mode_fixture')}
            </span>
          ) : null}
        </div>
        <div className="main">{children}</div>
      </main>
    </div>
  );
}

function ThemeSwitch() {
  const [theme, setTheme] = useTheme();
  return (
    <div className="theme-switch">
      <p className="sidebar__label">{t('shell.appearance')}</p>
      <div className="theme-switch__options" role="group" aria-label={t('shell.theme_group')}>
        <button type="button" aria-pressed={theme === 'light'} onClick={() => setTheme('light')}>
          <Icon name="sun" />
          {t('shell.theme_light')}
        </button>
        <button type="button" aria-pressed={theme === 'dark'} onClick={() => setTheme('dark')}>
          <Icon name="moon" />
          {t('shell.theme_dark')}
        </button>
      </div>
    </div>
  );
}

function PersonaChip() {
  const { api, me, setMe, bump } = useApp();
  const route = useErrorRouter();
  const navigate = useNavigate();
  const [personas, setPersonas] = useState<Persona[]>([]);
  const locked = me?.studyLocked ?? false;

  useEffect(() => {
    if (locked) return;
    let live = true;
    api.call('personas').then(
      (r) => live && setPersonas(r.personas),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [api, locked]);

  if (!me?.persona) return null;
  if (locked) {
    return (
      <div className="persona">
        <div className="persona__row">
          <span className="persona__avatar" aria-hidden="true">{me.persona.displayName.slice(0, 1)}</span>
          <span className="persona__who">
            <strong>{me.persona.displayName}</strong>
            <span>{me.persona.role}</span>
          </span>
        </div>
        <StatusChip label={label('session.persona_locked')} />
      </div>
    );
  }
  return (
    <div className="persona persona--picker">
      <select
        aria-label={t('enter.choose_persona')}
        value={me.persona.id}
        onChange={(event) => {
          api.call('selectPersona', { body: { personaId: event.target.value } }).then(
            (next) => {
              setMe(next);
              bump();
              navigate('/my-work');
            },
            route,
          );
        }}
      >
        {(personas.length > 0 ? personas : [me.persona]).map((p) => (
          <option key={p.id} value={p.id}>
            {`${p.displayName} · ${p.role}`}
          </option>
        ))}
      </select>
    </div>
  );
}
