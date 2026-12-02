// §14.26 (component half), DR3-8, DR4-3, NFR-TR-05: buttons come only from allowedActions; a disabled
// action stays focusable with aria-disabled and its visible reason; Retry evidence is the next Tab stop;
// an expired item shows "Checking evidence…" while it re-checks; no option is preselected.
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { ActionState } from '#shared/dto/common.ts';
import type { ItemAction } from '#shared/enums.ts';
import { t } from '../lib/text.ts';
import '../test/render.tsx';
import { ActionBar } from './ActionBar.tsx';

const on = (action: ItemAction, options: ActionState['options'] = null): ActionState => ({ action, enabled: true, reason: null, options });
const off = (action: ItemAction, reason: 'evidence_unavailable' | 'checking_evidence' = 'evidence_unavailable'): ActionState => ({ action, enabled: false, reason, options: null });
const REMIND = on('remind_later', ['in_1_hour', 'tomorrow_0900']);

const button = (name: string) => screen.getByRole('button', { name: new RegExp(`^${name}`) });

describe('ActionBar', () => {
  it('renders exactly the allowed actions, in order, with vocabulary labels', () => {
    render(<ActionBar actions={[on('confirm'), on('not_relevant'), REMIND, on('dismiss')]} onAction={() => {}} />);
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual([t('action.confirm'), t('action.not_relevant'), t('action.remind_later'), t('action.dismiss')]);
  });

  it('renders the four review buttons with equal weight and nothing preselected (NFR-TR-05)', () => {
    render(<ActionBar actions={[on('confirm'), on('not_relevant'), REMIND, on('dismiss')]} onAction={() => {}} />);
    const buttons = screen.getAllByRole('button');
    expect(new Set(buttons.map((b) => b.className)).size).toBe(1);
    expect(buttons[0]?.className).toContain('btn--secondary');
    for (const b of buttons) {
      expect(b.getAttribute('aria-pressed')).not.toBe('true');
      expect(b.className).not.toContain('selected');
    }
  });

  it('renders no button for an action the API did not send', () => {
    render(<ActionBar actions={[on('reopen'), on('undo')]} onAction={() => {}} />);
    expect(screen.queryByRole('button', { name: t('action.confirm') })).toBeNull();
    expect(screen.getAllByRole('button')).toHaveLength(2);
  });

  it('calls onAction with the action', async () => {
    const onAction = vi.fn();
    render(<ActionBar actions={[on('confirm')]} onAction={onAction} />);
    await userEvent.click(button(t('action.confirm')));
    expect(onAction).toHaveBeenCalledWith('confirm', undefined);
  });

  it('DR3-8: an unavailable item keeps its resolving actions focusable, aria-disabled, with the reason linked', async () => {
    const onAction = vi.fn();
    render(
      <ActionBar
        evidenceState="unavailable"
        actions={[off('confirm'), off('not_relevant'), REMIND, off('dismiss'), on('retry_evidence')]}
        onAction={onAction}
      />,
    );
    for (const name of [t('action.confirm'), t('action.not_relevant'), t('action.dismiss')]) {
      const b = button(name);
      expect(b.getAttribute('aria-disabled')).toBe('true');
      expect(b.hasAttribute('disabled')).toBe(false);
      const reasonId = b.getAttribute('aria-describedby') ?? '';
      expect(document.getElementById(reasonId)?.textContent).toBe(t('evidence.unavailable_retry_first'));
    }
    expect(screen.getByText(t('evidence.unavailable_retry_first'))).toBeTruthy();
    await userEvent.click(button(t('action.confirm')));
    expect(onAction).not.toHaveBeenCalled();
    expect(button(t('action.remind_later')).getAttribute('aria-disabled')).toBeNull();
  });

  it('DR3-8: Retry evidence is the next Tab stop after the disabled actions', async () => {
    render(<ActionBar evidenceState="unavailable" actions={[off('confirm'), off('not_relevant'), REMIND, off('dismiss'), on('undo'), on('retry_evidence')]} onAction={() => {}} />);
    button(t('action.dismiss')).focus();
    await userEvent.tab();
    expect(document.activeElement?.textContent).toBe(t('action.retry_evidence'));
  });

  it('V1-C: Undo and Reopen stay enabled while evidence is unavailable', () => {
    render(<ActionBar evidenceState="unavailable" actions={[on('reopen'), on('undo'), on('retry_evidence')]} onAction={() => {}} />);
    expect(button(t('action.reopen')).getAttribute('aria-disabled')).toBeNull();
    expect(button(t('action.undo')).getAttribute('aria-disabled')).toBeNull();
  });

  it('DR4-3: while an expired item re-checks, the resolving buttons say "Checking evidence…" and the group is busy', () => {
    render(
      <ActionBar evidenceState="expired" recheck="checking" actions={[off('confirm', 'checking_evidence'), REMIND, off('dismiss', 'checking_evidence')]} onAction={() => {}} />,
    );
    const confirm = button(t('action.confirm'));
    expect(confirm.getAttribute('aria-disabled')).toBe('true');
    expect(document.getElementById(confirm.getAttribute('aria-describedby') ?? '')?.textContent).toBe(t('evidence.checking'));
    expect(screen.getByRole('group').getAttribute('aria-busy')).toBe('true');
  });

  it('DR4-3: a successful re-check waits for refreshed server actions', () => {
    render(<ActionBar evidenceState="expired" recheck="ok" actions={[off('confirm', 'checking_evidence'), REMIND, off('dismiss', 'checking_evidence')]} onAction={() => {}} />);
    expect(button(t('action.confirm')).getAttribute('aria-disabled')).toBe('true');
    expect(screen.queryByText(t('evidence.checking'))).not.toBeNull();
    expect(screen.queryByText(t('evidence.unavailable_retry_first'))).toBeNull();
    expect(screen.getByRole('group').getAttribute('aria-busy')).not.toBe('true');
  });

  it('DR4-3: a failed re-check shows "Evidence unavailable: retry first"', () => {
    render(<ActionBar evidenceState="expired" recheck="failed" actions={[off('confirm', 'checking_evidence'), REMIND, off('dismiss', 'checking_evidence'), on('retry_evidence')]} onAction={() => {}} />);
    const confirm = button(t('action.confirm'));
    expect(confirm.getAttribute('aria-disabled')).toBe('true');
    expect(document.getElementById(confirm.getAttribute('aria-describedby') ?? '')?.textContent).toBe(t('evidence.unavailable_retry_first'));
  });

  it('FR-RV-09: Remind later offers 1 hour and Tomorrow 9:00', async () => {
    const onAction = vi.fn();
    render(<ActionBar actions={[REMIND]} onAction={onAction} />);
    const remind = button(t('action.remind_later'));
    expect(remind.getAttribute('aria-expanded')).toBe('false');
    await userEvent.click(remind);
    expect(remind.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('button', { name: t('remind.in_1_hour') })).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: t('remind.tomorrow_0900') }));
    expect(onAction).toHaveBeenCalledWith('remind_later', 'tomorrow_0900');
  });

  it('Esc closes the Remind later options', async () => {
    render(<ActionBar actions={[REMIND]} onAction={() => {}} />);
    await userEvent.click(button(t('action.remind_later')));
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('button', { name: t('remind.in_1_hour') })).toBeNull();
  });

  it('a label override renders another vocabulary entry (Undo last action in the queue)', () => {
    render(<ActionBar actions={[on('undo')]} labels={{ undo: 'queue.undo_last' }} onAction={() => {}} />);
    expect(screen.getByRole('button', { name: t('queue.undo_last') })).toBeTruthy();
  });

  it('a busy action shows a spinner and is disabled ("Any save: button spinner")', () => {
    render(<ActionBar actions={[on('confirm'), on('dismiss')]} busyAction="confirm" onAction={() => {}} />);
    const b = button(t('action.confirm'));
    expect(b.getAttribute('aria-busy')).toBe('true');
    expect(b.getAttribute('aria-disabled')).toBe('true');
  });

  it('excluded actions (set_status) are left to their own control', () => {
    render(<ActionBar actions={[{ action: 'set_status', enabled: true, reason: null, options: ['confirmed'] }, on('undo')]} exclude={['set_status']} onAction={() => {}} />);
    expect(screen.getAllByRole('button')).toHaveLength(1);
  });
});
