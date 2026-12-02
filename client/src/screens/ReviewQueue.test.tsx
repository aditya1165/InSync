// Review queue (design §13.3 row "Review queue"; D2, D5, DR3-2, DR3-7, DR3-8; §14.35/§14.44/§14.62
// component halves).
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { FakeApi } from '../api/fake/fakeApi.ts';
import { t } from '../lib/text.ts';
import { precedes, renderApp } from '../test/render.tsx';

const fakeFor = () => new FakeApi({ personaId: 'pat' });
const item = (title: RegExp) => screen.findByRole('button', { name: title });
const detail = () => screen.findByRole('complementary');

describe('Review queue: tabs and filters (DR3-2)', () => {
  it('shows state tabs with counts and FilterChips for the selected tab, default All', async () => {
    renderApp(fakeFor(), '/review-queue');
    const tabs = await screen.findAllByRole('tab');
    expect(tabs.map((tab) => tab.textContent)).toEqual([`${t('uncertainty.needs_review')} 11`, `${t('action.remind_later')} 0`, `${t('queue.tab.resolved')} 1`]);
    expect(tabs[0]?.getAttribute('aria-selected')).toBe('true');
    const chips = within(screen.getByRole('toolbar')).getAllByRole('button');
    expect(chips.map((c) => c.textContent)).toEqual([
      t('queue.filter.all', { count: 11 }),
      t('queue.filter.impacts', { count: 3 }),
      t('queue.filter.links', { count: 5 }),
      t('queue.filter.decisions', { count: 3 }),
    ]);
    expect(chips.filter((c) => c.getAttribute('aria-pressed') === 'true').map((c) => c.textContent)).toEqual([t('queue.filter.all', { count: 11 })]);
  });

  it('the nav badge equals Needs review', async () => {
    renderApp(fakeFor(), '/review-queue');
    expect(await screen.findByRole('link', { name: `${t('nav.review_queue')} 11` })).toBeTruthy();
  });

  it('a filter chip narrows the list to one type', async () => {
    const fake = fakeFor();
    renderApp(fake, '/review-queue');
    await screen.findAllByRole('tab');
    await userEvent.click(screen.getByRole('button', { name: t('queue.filter.links', { count: 5 }) }));
    await waitFor(() => expect(screen.getAllByRole('listitem').filter((li) => li.closest('.queue-list'))).toHaveLength(5));
    expect(fake.callsTo('reviewQueue').at(-1)).toEqual({ query: { tab: 'needs_review', type: 'link' } });
  });

  it('a tab with nothing in it says "Nothing needs review." and disables zero chips', async () => {
    renderApp(fakeFor(), '/review-queue');
    await userEvent.click(await screen.findByRole('tab', { name: /^Remind later/ }));
    expect(await screen.findByText(t('queue.empty'))).toBeTruthy();
    const zero = screen.getByRole('button', { name: t('queue.filter.impacts', { count: 0 }) }) as HTMLButtonElement;
    expect(zero.disabled).toBe(true);
  });

  it('lists uncertain items first (FR-RV-02)', async () => {
    renderApp(fakeFor(), '/review-queue');
    await screen.findAllByRole('tab');
    const list = await waitFor(() => document.querySelector('.queue-list') as HTMLElement);
    const names = within(list).getAllByRole('button').map((b) => b.textContent ?? '');
    expect(names[0]).toMatch(/^Impact.*#18/);
    expect(names.at(-1)).toMatch(/^Decision status.*DEC-3/);
  });
});

describe('Review queue: detail (D2, D5)', () => {
  it('D2: the detail starts with the item header, then evidence, then the AI suggestion, then actions', async () => {
    renderApp(fakeFor(), '/review-queue');
    await userEvent.click(await item(/^Impact.*#12 Rename a sample field/));
    const panel = await detail();
    const header = within(panel).getByRole('heading', { level: 2 });
    expect(header.textContent).toBe('#12 Rename a sample field');
    expect(within(panel).getAllByText(t('queue.type.impact')).length).toBeGreaterThan(0);
    expect(within(panel).getAllByText(t('pr_state.may_affect_open')).length).toBeGreaterThan(0);
    const open = within(panel).getByRole('link', { name: t('queue.open_card') });
    expect(open.getAttribute('href')).toBe('/my-work?task=1&card=12%3Acmp-card');
    const evidence = within(panel).getByRole('heading', { name: t('card.section.evidence') });
    const ai = within(panel).getByText(t('uncertainty.ai_suggestion'));
    const confirm = within(panel).getByRole('button', { name: t('action.confirm') });
    expect(precedes(header, evidence) && precedes(evidence, ai) && precedes(ai, confirm)).toBe(true);
  });

  it('a link item links to its decision and shows its stacked chips (T1 in the queue)', async () => {
    renderApp(fakeFor(), '/review-queue');
    await userEvent.click(await item(/^Link.*#21 Rework the sample list/));
    const panel = await detail();
    expect(within(panel).getByRole('link', { name: t('nav.decisions') }).getAttribute('href')).toBe('/decisions?d=DEC-2');
    expect([...(panel.querySelector('.chip-stack') as HTMLElement).querySelectorAll('li')].map((li) => li.textContent)).toEqual([
      t('link.rejected_earlier'),
      t('link.decision_changed'),
      t('link.pr_changed_since_rejected'),
    ]);
  });

  it('§14.44: a decision item shows the same changed state as the other surfaces', async () => {
    renderApp(fakeFor(), '/review-queue');
    await userEvent.click(await item(/^Decision status.*DEC-1/));
    const panel = await detail();
    expect((await within(panel).findAllByText(t('status.changed_since_confirmed'))).length).toBeGreaterThan(0);
    expect(within(panel).getByRole('heading', { name: t('set_status.heading_new_reading') })).toBeTruthy();
  });

  it('§14.62: a link with unavailable evidence shows exactly the actions the API allows', async () => {
    const fake = fakeFor();
    const link = fake.state.links.get(9)!;
    fake.state.links.set(9, {
      ...link,
      evidenceState: 'unavailable',
      allowedActions: [
        { action: 'confirm_link', enabled: false, reason: 'evidence_unavailable', options: null },
        { action: 'reject_link', enabled: false, reason: 'evidence_unavailable', options: null },
        { action: 'retry_evidence', enabled: true, reason: null, options: null },
      ],
    });
    renderApp(fake, '/review-queue');
    await userEvent.click(await item(/^Link.*#15/));
    const panel = await detail();
    const group = within(panel).getByRole('group');
    expect(within(group).getAllByRole('button').map((b) => [b.textContent, b.getAttribute('aria-disabled')])).toEqual([
      [t('action.confirm_link'), 'true'],
      [t('action.reject_link'), 'true'],
      [t('action.retry_evidence'), null],
    ]);
    expect(within(panel).getByText(t('evidence.unavailable_retry_first'))).toBeTruthy();
  });

  it('Remind later moves the item to the Remind later tab', async () => {
    renderApp(fakeFor(), '/review-queue');
    await userEvent.click(await item(/^Impact.*#12 Rename a sample field/));
    const panel = await detail();
    await userEvent.click(within(panel).getByRole('button', { name: t('action.remind_later') }));
    await userEvent.click(within(panel).getByRole('button', { name: t('remind.in_1_hour') }));
    expect(await screen.findByRole('tab', { name: `${t('action.remind_later')} 1` })).toBeTruthy();
    expect(screen.getByRole('link', { name: `${t('nav.review_queue')} 10` })).toBeTruthy();
  });

  it('shows Review history and Undo last action for the item', async () => {
    const fake = fakeFor();
    renderApp(fake, '/review-queue');
    await userEvent.click(await item(/^Impact.*#12 Rename a sample field/));
    const panel = await detail();
    await userEvent.click(within(panel).getByRole('button', { name: t('action.confirm') }));
    await within(panel).findByText(t('save.confirmed_by_you'));
    await userEvent.click(within(panel).getByRole('button', { name: t('queue.history') }));
    const history = await within(panel).findByRole('list', { name: t('queue.history') });
    expect(within(history).getByText(new RegExp(`Pat · ${t('action.confirm')}`))).toBeTruthy();
    await userEvent.click(within(panel).getByRole('button', { name: t('queue.undo_last') }));
    await waitFor(() => expect(fake.callsTo('undo')).toEqual([{ params: { type: 'review_item', id: '21' }, body: { expectedVersion: 3, epoch: 1 } }]));
    expect(await within(panel).findByRole('button', { name: t('action.confirm') })).toBeTruthy();
  });

  it('D9: arrow keys move through the queue list; Esc closes the detail', async () => {
    renderApp(fakeFor(), '/review-queue');
    const first = await item(/^Impact.*#18/);
    first.focus();
    await userEvent.keyboard('{ArrowDown}');
    expect(document.activeElement?.textContent).toMatch(/^Link/);
    await detail();
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('complementary')).toBeNull());
  });

  it('says "Nothing needs review." when the queue is empty', async () => {
    const fake = fakeFor();
    fake.state.plans.clear();
    fake.state.links.clear();
    fake.state.decisions.clear();
    renderApp(fake, '/review-queue');
    expect(await screen.findByText(t('queue.empty'))).toBeTruthy();
  });
});
