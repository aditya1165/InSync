// §14.26 (component half) across all three item types: with unavailable evidence, every resolving action
// on impacts, links and decision statuses is aria-disabled with the reason linked by aria-describedby,
// Retry evidence is the next Tab stop, and the buttons are exactly the API's allowedActions.
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { ActionState } from '#shared/dto/common.ts';
import { FakeApi } from '../api/fake/fakeApi.ts';
import { t } from '../lib/text.ts';
import { renderApp } from '../test/render.tsx';

const off = (action: ActionState['action'], options: ActionState['options'] = null): ActionState => ({ action, enabled: false, reason: 'evidence_unavailable', options });
const on = (action: ActionState['action']): ActionState => ({ action, enabled: true, reason: null, options: null });
const reasonOf = (el: HTMLElement) => document.getElementById(el.getAttribute('aria-describedby') ?? '')?.textContent;

describe('§14.26: unavailable evidence on every item type', () => {
  it('impact (Review queue detail)', async () => {
    renderApp(new FakeApi({ personaId: 'pat' }), '/review-queue');
    await userEvent.click(await screen.findByRole('button', { name: /^Impact.*#18/ }));
    const panel = await screen.findByRole('complementary');
    for (const name of [t('action.confirm'), t('action.not_relevant'), t('action.dismiss')]) {
      const b = within(panel).getByRole('button', { name });
      expect(b.getAttribute('aria-disabled')).toBe('true');
      expect(reasonOf(b)).toBe(t('evidence.unavailable_retry_first'));
    }
    within(panel).getByRole('button', { name: t('action.dismiss') }).focus();
    await userEvent.tab();
    expect(document.activeElement?.textContent).toBe(t('action.retry_evidence'));
  });

  it('link (Decisions & links detail): Undo stays enabled', async () => {
    const fake = new FakeApi({ personaId: 'pat' });
    const link = fake.state.links.get(5)!;
    const changed = { ...link, evidenceState: 'unavailable' as const, allowedActions: [off('confirm_link'), off('reject_link'), on('undo'), on('retry_evidence')] };
    fake.state.links.set(5, changed);
    const d = fake.state.decisions.get('DEC-1')!;
    fake.state.decisions.set('DEC-1', { ...d, links: [changed] });
    renderApp(fake, '/decisions?d=DEC-1');
    const panel = await screen.findByRole('complementary');
    // The panel is a landmark from the start; its content arrives with the detail response.
    const row = (await within(panel).findByRole('heading', { name: /^#12 / })).closest('li') as HTMLElement;
    const buttons = within(row).getAllByRole('button');
    expect(buttons.map((b) => b.textContent)).toEqual([t('action.confirm_link'), t('action.reject_link'), t('action.retry_evidence'), t('action.undo')]);
    expect(reasonOf(buttons[0] as HTMLElement)).toBe(t('evidence.unavailable_retry_first'));
    expect(buttons[3]?.getAttribute('aria-disabled')).toBeNull();
    (buttons[1] as HTMLElement).focus();
    await userEvent.tab();
    expect(document.activeElement?.textContent).toBe(t('action.retry_evidence'));
  });

  it('decision status (Set status)', async () => {
    const fake = new FakeApi({ personaId: 'pat' });
    const d = fake.state.decisions.get('DEC-3')!;
    fake.state.decisions.set('DEC-3', { ...d, evidenceState: 'unavailable', allowedActions: [off('set_status', ['confirmed', 'unresolved', 'not_a_decision']), on('retry_evidence')] });
    renderApp(fake, '/decisions?d=DEC-3');
    const panel = await screen.findByRole('complementary');
    const radios = await within(panel).findAllByRole('radio');
    for (const r of radios) {
      expect(r.getAttribute('aria-disabled')).toBe('true');
      expect(reasonOf(r)).toBe(t('evidence.unavailable_retry_first'));
    }
    (radios[0] as HTMLElement).focus();
    await userEvent.tab();
    expect(document.activeElement?.textContent).toBe(t('action.retry_evidence'));
    await userEvent.click(radios[1] as HTMLElement);
    expect(radios.every((r) => r.getAttribute('aria-checked') === 'false')).toBe(true);
    expect(within(panel).queryByRole('button', { name: t('action.save') })).toBeNull();
  });
});
