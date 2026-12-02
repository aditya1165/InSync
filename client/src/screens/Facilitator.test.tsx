// Facilitator (W6, D10, A-9): a hidden route behind the admin code, with mode (Fixture only in
// Increment 1), variant, study persona, reset and (Should) log export.
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { FakeApi } from '../api/fake/fakeApi.ts';
import { t } from '../lib/text.ts';
import { renderApp } from '../test/render.tsx';

describe('Facilitator', () => {
  it('is not in the navigation', async () => {
    renderApp(new FakeApi({ personaId: 'pat' }), '/catchup');
    const nav = await screen.findByRole('navigation');
    expect([...nav.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual(['/my-work', '/team-activity', '/decisions', '/review-queue', '/dependencies']);
  });

  it('asks for the admin code, then offers mode, variant, study persona and reset', async () => {
    const fake = new FakeApi({ signedIn: true, adminCode: 'admin-code' });
    renderApp(fake, '/facilitator');
    await userEvent.type(await screen.findByLabelText(t('admin.code')), 'wrong');
    await userEvent.click(screen.getByRole('button', { name: t('enter.continue') }));
    expect(await screen.findByText(t('enter.invalid_code'))).toBeTruthy();
    await userEvent.clear(screen.getByLabelText(t('admin.code')));
    await userEvent.type(screen.getByLabelText(t('admin.code')), 'admin-code');
    await userEvent.click(screen.getByRole('button', { name: t('enter.continue') }));

    const mode = await screen.findByRole('radiogroup', { name: t('admin.mode') });
    expect([...mode.querySelectorAll('input')].map((i) => i.value)).toEqual(['fixture']);
    await userEvent.selectOptions(screen.getByLabelText(t('admin.variant')), '5b');
    await userEvent.selectOptions(screen.getByLabelText(t('admin.study_persona')), 'jordan');
    await userEvent.click(screen.getByRole('button', { name: t('admin.reset') }));
    await waitFor(() => expect(fake.callsTo('adminReset')).toEqual([{ body: { mode: 'fixture', variant: '5b', studyPersonaId: 'jordan' } }]));
    expect(fake.state.epoch).toBe(2);
  });

  it('a demo reset sends no study persona', async () => {
    const fake = new FakeApi({ signedIn: true, admin: true });
    renderApp(fake, '/facilitator');
    await userEvent.click(await screen.findByRole('button', { name: t('admin.reset') }));
    await waitFor(() => expect(fake.callsTo('adminReset')).toEqual([{ body: { mode: 'fixture', variant: 'none', studyPersonaId: null } }]));
  });

  it('offers the study log export (Should)', async () => {
    renderApp(new FakeApi({ signedIn: true, admin: true }), '/facilitator');
    expect((await screen.findByRole('link', { name: t('admin.export_log') })).getAttribute('href')).toBe('/api/admin/study-log.csv');
  });
});
