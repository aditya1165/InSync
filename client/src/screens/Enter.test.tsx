// Enter and the session (W1, D10, UD-16; design §13.3 "Any save": Reset). Access code, then persona;
// the study persona lock is a read-only chip; a stale epoch shows the full-screen reset.
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { FakeApi, apiError } from '../api/fake/fakeApi.ts';
import { t } from '../lib/text.ts';
import { renderApp } from '../test/render.tsx';

describe('Enter (W1)', () => {
  it('asks for the access code, then a persona, then opens Catch-up', async () => {
    const fake = new FakeApi({ accessCode: 'good-code' });
    renderApp(fake, '/catchup');
    const code = await screen.findByLabelText(t('enter.access_code'));
    await userEvent.type(code, 'good-code');
    await userEvent.click(screen.getByRole('button', { name: t('enter.continue') }));
    expect(await screen.findByRole('heading', { name: t('enter.choose_persona') })).toBeTruthy();
    await userEvent.click(await screen.findByRole('button', { name: /^Pat/ }));
    expect(await screen.findByRole('navigation')).toBeTruthy();
    expect(await screen.findByText(/^Pick one of your tasks/)).toBeTruthy();
    expect(fake.callsTo('selectPersona')).toEqual([{ body: { personaId: 'pat' } }]);
  });

  it('says when the access code is wrong', async () => {
    renderApp(new FakeApi({ accessCode: 'good-code' }), '/catchup');
    await userEvent.type(await screen.findByLabelText(t('enter.access_code')), 'nope');
    await userEvent.click(screen.getByRole('button', { name: t('enter.continue') }));
    expect(await screen.findByText(t('enter.invalid_code'))).toBeTruthy();
  });

  it('D10: in a study session the locked persona is a read-only chip', async () => {
    const fake = new FakeApi({ signedIn: true, studyPersonaId: 'jordan' });
    renderApp(fake, '/catchup');
    await screen.findByRole('heading', { name: t('enter.choose_persona') });
    expect(await screen.findByText(t('session.persona_locked'))).toBeTruthy(); // the roster loads after the heading
    expect(screen.queryByRole('button', { name: /^Pat/ })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: t('enter.continue') }));
    await screen.findByRole('navigation');
    expect(fake.callsTo('selectPersona')).toEqual([{ body: { personaId: 'jordan' } }]);
  });
});

describe('Header persona chip (D10)', () => {
  it('demo sessions keep a persona dropdown that switches persona', async () => {
    const fake = new FakeApi({ personaId: 'pat' });
    renderApp(fake, '/catchup');
    const select = await screen.findByRole('combobox', { name: t('enter.choose_persona') });
    await waitFor(() => expect(within(select).getAllByRole('option').length).toBeGreaterThan(1)); // the roster loads after the chip
    await userEvent.selectOptions(select, 'jordan');
    await waitFor(() => expect(fake.callsTo('selectPersona')).toEqual([{ body: { personaId: 'jordan' } }]));
  });

  it('study sessions show the persona read-only, with no dropdown', async () => {
    renderApp(new FakeApi({ personaId: 'jordan', studyPersonaId: 'jordan' }), '/catchup');
    const banner = await screen.findByRole('banner');
    expect(within(banner).getByText('Jordan')).toBeTruthy();
    expect(within(banner).getByText(t('session.persona_locked'))).toBeTruthy();
    expect(within(banner).queryByRole('combobox')).toBeNull();
  });
});

describe('Reset (design §13.3 "Any save")', () => {
  it('a 409 RESET shows the full-screen reset message and a persona picker', async () => {
    const fake = new FakeApi({ personaId: 'pat' });
    fake.failNext('startCatchup', apiError('RESET'));
    renderApp(fake, '/catchup?task=1');
    expect(await screen.findByRole('heading', { name: t('session.reset') })).toBeTruthy();
    expect(screen.queryByRole('navigation')).toBeNull();
    await userEvent.click(await screen.findByRole('button', { name: /^Pat/ })); // the roster loads after the message
    expect(await screen.findByRole('navigation')).toBeTruthy();
  });

  it('§14.13 (client half): after a facilitator reset, the next save from a stale tab gets RESET', async () => {
    const fake = new FakeApi({ personaId: 'pat' });
    renderApp(fake, '/decisions?d=DEC-3');
    const panel = await screen.findByRole('complementary');
    fake.state.epoch += 1;
    await userEvent.click(await within(panel).findByRole('radio', { name: t('set_status.unresolved') }));
    await userEvent.click(within(panel).getByRole('button', { name: t('action.save') }));
    expect(await screen.findByRole('heading', { name: t('session.reset') })).toBeTruthy();
  });
});
