// D7 and D9 (UD-15) on every screen: landmarks (nav, main, the detail panel as complementary), the
// polite live region, the `</>` mark and fixed nav icons, and no axe violations. Colour contrast is
// checked on the tokens (tokens.test) because jsdom has no layout; the browser axe run is E2E (5.G).
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { FakeApi } from '../api/fake/fakeApi.ts';
import { NOW } from '../api/fake/seed.ts';
import { fmtTime } from '../lib/format.ts';
import { t } from '../lib/text.ts';
import { axeViolations, renderApp } from '../test/render.tsx';

const fakeFor = () => new FakeApi({ personaId: 'pat' });

describe('shell (D7, D9)', () => {
  it('has nav, main and a polite live region', async () => {
    renderApp(fakeFor(), '/catchup');
    const nav = await screen.findByRole('navigation');
    expect(screen.getByRole('main')).toBeTruthy();
    const live = document.querySelector('[data-live-region]') as HTMLElement;
    expect(live.getAttribute('aria-live')).toBe('polite');
    // The Review queue badge arrives with the first queue response.
    await waitFor(() => expect([...nav.querySelectorAll('a')].map((a) => a.textContent)).toEqual([t('nav.my_work'), t('nav.team_activity'), t('nav.decisions'), `${t('nav.review_queue')} 11`, t('nav.dependencies')]));
  });

  it('shows the </> mark and the fixed Lucide nav icons (D7)', async () => {
    renderApp(fakeFor(), '/catchup');
    const nav = await screen.findByRole('navigation');
    expect([...nav.querySelectorAll('a [data-icon]')].map((i) => i.getAttribute('data-icon'))).toEqual(['my-work', 'team-activity', 'git-merge', 'list-checks', 'network']);
    expect(document.querySelector('[data-brand-mark] [data-icon="code-xml"]')).not.toBeNull();
  });

  it('marks the current nav item', async () => {
    renderApp(fakeFor(), '/review-queue');
    const current = await waitFor(() => {
      const el = document.querySelector('nav a[aria-current="page"]');
      if (!el) throw new Error('no current');
      return el;
    });
    expect(current.getAttribute('href')).toBe('/review-queue');
  });
});

describe('theme switch (UI re-skin, UI-R1)', () => {
  it('starts Light, switches to Dark, remembers it and has no axe violations in Dark', async () => {
    localStorage.removeItem('caac-theme');
    document.documentElement.dataset.theme = 'light';
    renderApp(fakeFor(), '/catchup');
    const group = await screen.findByRole('group', { name: t('shell.theme_group') });
    const light = within(group).getByRole('button', { name: t('shell.theme_light') });
    const dark = within(group).getByRole('button', { name: t('shell.theme_dark') });
    expect(light.getAttribute('aria-pressed')).toBe('true');
    expect(dark.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(dark);
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(localStorage.getItem('caac-theme')).toBe('dark');
    expect(dark.getAttribute('aria-pressed')).toBe('true');
    expect(await axeViolations()).toEqual([]);
    fireEvent.click(light);
    expect(document.documentElement.dataset.theme).toBe('light');
  });

  it('shows the breadcrumb and the mode pill in the top bar', async () => {
    renderApp(fakeFor(), '/review-queue');
    await screen.findByText(t('shell.mode_fixture'));
    expect(document.querySelector('.crumbs strong')?.textContent).toBe(t('nav.review_queue'));
  });
});

describe('axe (no violations) on every screen', () => {
  it('Enter', async () => {
    renderApp(new FakeApi(), '/catchup');
    await screen.findByLabelText(t('enter.access_code'));
    expect(await axeViolations()).toEqual([]);
  });

  it('Persona choice', async () => {
    renderApp(new FakeApi({ signedIn: true }), '/catchup');
    await screen.findByRole('heading', { name: t('enter.choose_persona') });
    expect(await axeViolations()).toEqual([]);
  });

  it('Catch-up with cards', async () => {
    renderApp(fakeFor(), '/catchup?task=1');
    await screen.findByText(new RegExp(`^${t('catchup.updated', { time: fmtTime(NOW) })}`), undefined, { timeout: 3000 });
    (screen.getByRole('button', { name: /^#12 / }) as HTMLButtonElement).click();
    await screen.findByText(t('card.no_code_modified'));
    expect(await axeViolations()).toEqual([]);
  });

  it('Decisions & links with a detail panel', async () => {
    renderApp(fakeFor(), '/decisions?d=DEC-2');
    await screen.findByRole('complementary');
    await waitFor(() => expect(document.querySelector('.messages')).not.toBeNull());
    expect(await axeViolations()).toEqual([]);
  });

  it('Review queue with a detail panel', async () => {
    renderApp(fakeFor(), '/review-queue');
    (await screen.findByRole('button', { name: /^Impact.*#12/ })).click();
    await screen.findByRole('complementary');
    expect(await axeViolations()).toEqual([]);
  });

  it('Dependencies with a detail panel and the edit form', async () => {
    renderApp(fakeFor(), '/dependencies?m=cmp-card');
    await screen.findByRole('complementary');
    expect(await axeViolations()).toEqual([]);
    (screen.getByRole('button', { name: t('action.edit_mapping') }) as HTMLButtonElement).click();
    await screen.findByRole('button', { name: t('action.save') });
    expect(await axeViolations()).toEqual([]);
  });

  it('Facilitator', async () => {
    renderApp(new FakeApi({ signedIn: true, admin: true }), '/facilitator');
    await screen.findByRole('button', { name: t('admin.reset') });
    expect(await axeViolations()).toEqual([]);
  });

  it('Reset screen', async () => {
    const fake = fakeFor();
    fake.state.epoch += 1;
    renderApp(fake, '/catchup?task=1');
    await screen.findByRole('heading', { name: t('session.reset') });
    expect(await axeViolations()).toEqual([]);
  });
});
