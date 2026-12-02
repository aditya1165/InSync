// Decisions & links (design §13.3 rows "Decisions & links", "Decision detail, changed reading", "Linked
// PR row and Link queue item"; D11, DR3-1, DR3-5, DR3-6, DR4-1, DR4-2, DR4-4, DR4-6; T1).
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { DecisionDetail } from '#shared/dto/decisions.ts';
import { label } from '#shared/vocabulary.ts';
import { FakeApi, apiError } from '../api/fake/fakeApi.ts';
import { t } from '../lib/text.ts';
import { precedes, renderApp } from '../test/render.tsx';

const fakeFor = () => new FakeApi({ personaId: 'pat' });
const row = async (id: string) => (await screen.findByRole('button', { name: new RegExp(`^${id} `) })).closest('tr') as HTMLElement;
const detail = async (name: RegExp) => (await screen.findByRole('complementary', { name })) as HTMLElement;
const linkRow = (root: HTMLElement, prNumber: number) =>
  (within(root).getByRole('heading', { name: new RegExp(`^#${prNumber} `) }).closest('li') as HTMLElement);

describe('Decisions list (D11, DR3-1)', () => {
  it('has Decision, Status, Linked PRs and Thread columns', async () => {
    renderApp(fakeFor(), '/decisions');
    await row('DEC-1');
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual([
      t('decisions.column.decision'),
      t('decisions.column.status'),
      t('decisions.column.linked_prs'),
      t('decisions.column.thread'),
    ]);
  });

  it('DR3-1: the Status cell stacks the human status chip over the amber Changed chip', async () => {
    renderApp(fakeFor(), '/decisions');
    const status = within(await row('DEC-1')).getAllByRole('cell')[0] as HTMLElement;
    expect([...status.querySelectorAll('li')].map((li) => li.textContent)).toEqual([
      t('status.confirmed_by', { name: 'Riley', date: 'Nov 26' }),
      t('status.changed_since_confirmed'),
    ]);
  });

  it('§14.67: a decision marked unresolved shows "Marked unresolved" and "Changed since reviewed", never Confirmed', async () => {
    renderApp(fakeFor(), '/decisions');
    const r = await row('DEC-2');
    expect(within(r).getByText(t('status.marked_unresolved_by', { name: 'Riley', date: 'Nov 26' }))).toBeTruthy();
    expect(within(r).getByText(t('status.changed_since_reviewed'))).toBeTruthy();
    expect(within(r).queryByText(/Confirmed ·/)).toBeNull();
  });

  it('D9: arrow keys move through the list; Esc closes the detail panel', async () => {
    renderApp(fakeFor(), '/decisions');
    const first = await screen.findByRole('button', { name: /^DEC-1 / });
    first.focus();
    await userEvent.keyboard('{ArrowDown}');
    expect(document.activeElement?.textContent).toMatch(/^DEC-2 /);
    await detail(/^DEC-2 /);
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('complementary')).toBeNull());
    expect(document.activeElement?.textContent).toMatch(/^DEC-2 /);
  });

  it('says how to start before any scan, naming the channels', async () => {
    const fake = fakeFor();
    const all = [...fake.state.decisions.values()];
    fake.state.decisions.clear();
    fake.state.lastScan = null;
    fake.state.scanReveals = all;
    renderApp(fake, '/decisions');
    expect(await screen.findByText(t('decisions.empty', { channels: '#sample-api and #sample-ui' }))).toBeTruthy();
    const scans = screen.getAllByRole('button', { name: t('action.scan') });
    await userEvent.click(scans[scans.length - 1] as HTMLElement);
    expect(await screen.findByRole('button', { name: /^DEC-1 / }, { timeout: 3000 })).toBeTruthy();
  });

  it('shows the stage strip while scanning', async () => {
    const fake = fakeFor();
    fake.state.pollLimit = 1;
    renderApp(fake, '/decisions');
    await row('DEC-1');
    await userEvent.click(screen.getByRole('button', { name: t('action.scan') }));
    await waitFor(() => expect(document.querySelector('.stage-strip [aria-current="step"]')?.textContent).toContain(t('stage.reading_discussions')));
  });

  it('a failed scan says Slack couldn\'t be reached, with Retry', async () => {
    const fake = fakeFor();
    fake.state.scanStatus = 'failed';
    renderApp(fake, '/decisions');
    await row('DEC-1');
    await userEvent.click(screen.getByRole('button', { name: t('action.scan') }));
    expect(await screen.findByText(t('decisions.slack_unreachable'), undefined, { timeout: 3000 })).toBeTruthy();
    expect(screen.getByRole('button', { name: t('action.retry') })).toBeTruthy();
  });

  it('a scan that could not read some channels says which', async () => {
    const fake = fakeFor();
    fake.state.scanStatus = 'partial';
    fake.state.scanNotices = [{ kind: 'channels_unreadable', channels: ['sample-ui'], label: label('decisions.channels_unreadable', { channels: '#sample-ui' }) }];
    renderApp(fake, '/decisions');
    await row('DEC-1');
    await userEvent.click(screen.getByRole('button', { name: t('action.scan') }));
    expect(await screen.findByText(t('decisions.channels_unreadable', { channels: '#sample-ui' }), undefined, { timeout: 3000 })).toBeTruthy();
  });
});

describe('Decision detail, changed reading (DR3-6)', () => {
  it('orders quoted messages → earlier reading → notice → new AI reading → Set status → Linked PRs', async () => {
    renderApp(fakeFor(), '/decisions?d=DEC-1');
    const panel = await detail(/^DEC-1 /);
    const message = await within(panel).findByText('Proposal: rename old_label to new_label in the sample response.');
    const earlier = within(panel).getByText(t('reading.confirmed'));
    const notice = within(panel).getByText(t('reading.notice_changed_after_confirmed', { name: 'Riley' }));
    const current = within(panel).getByText(t('reading.new_ai'));
    const setStatus = within(panel).getByRole('heading', { name: t('set_status.heading_new_reading') });
    const linked = within(panel).getByRole('heading', { name: t('decisions.column.linked_prs') });
    for (const [a, b] of [[message, earlier], [earlier, notice], [notice, current], [current, setStatus], [setStatus, linked]] as const) {
      expect(precedes(a, b)).toBe(true);
    }
    expect(within(panel).getByText(t('reading.confirmed_by', { name: 'Riley', date: 'Nov 26' }))).toBeTruthy();
  });

  it('§14.81: new messages are tagged "New since confirmed" on a confirmed decision, "New since reviewed" otherwise', async () => {
    renderApp(fakeFor(), '/decisions?d=DEC-1');
    const one = await detail(/^DEC-1 /);
    expect(within(one).getByText(t('thread.new_since_confirmed'))).toBeTruthy();
    expect(within(one).queryByText(t('thread.new_since_reviewed'))).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: /^DEC-2 / }));
    const two = await detail(/^DEC-2 /);
    expect(within(two).getByText(t('thread.new_since_reviewed'))).toBeTruthy();
  });

  it('§14.67: an unresolved decision is headed "Marked unresolved by <name>" with the reviewed notice', async () => {
    renderApp(fakeFor(), '/decisions?d=DEC-2');
    const panel = await detail(/^DEC-2 /);
    expect(within(panel).getByText(t('reading.marked_unresolved_by', { name: 'Riley', date: 'Nov 26' }))).toBeTruthy();
    expect(within(panel).getByText(t('reading.notice_changed_after_reviewed', { name: 'Riley' }))).toBeTruthy();
  });

  it('Set status offers the API\'s options with nothing selected (NFR-TR-05, OV6-9)', async () => {
    renderApp(fakeFor(), '/decisions?d=DEC-1');
    const panel = await detail(/^DEC-1 /);
    const radios = within(panel).getAllByRole('radio');
    expect(radios.map((r) => r.textContent)).toEqual([t('set_status.confirmed'), t('set_status.unresolved'), t('set_status.not_a_decision')]);
    expect(radios.every((r) => r.getAttribute('aria-checked') === 'false')).toBe(true);
  });

  it('saves a status bound to the version and observation shown', async () => {
    const fake = fakeFor();
    renderApp(fake, '/decisions?d=DEC-1');
    const panel = await detail(/^DEC-1 /);
    await userEvent.click(within(panel).getByRole('radio', { name: t('set_status.confirmed') }));
    await userEvent.click(within(panel).getByRole('button', { name: t('action.save') }));
    await waitFor(() => expect(within(panel).queryByText(t('reading.new_ai'))).toBeNull());
    expect(fake.callsTo('setDecisionStatus')).toEqual([{ params: { id: 'DEC-1' }, body: { versionId: 11, observationId: 51, status: 'confirmed', expectedVersion: 4, epoch: 1 } }]);
    expect(fake.violations).toEqual([]);
  });

  it('Superseded asks for the superseding decision and sends it', async () => {
    const fake = fakeFor();
    renderApp(fake, '/decisions?d=DEC-3');
    const panel = await detail(/^DEC-3 /);
    await userEvent.click(within(panel).getByRole('radio', { name: t('set_status.superseded') }));
    await userEvent.type(within(panel).getByLabelText(t('set_status.superseded_by_field')), 'DEC-1');
    await userEvent.click(within(panel).getByRole('button', { name: t('action.save') }));
    await waitFor(() => expect(fake.callsTo('setDecisionStatus')).toHaveLength(1));
    expect((fake.callsTo('setDecisionStatus')[0] as { body: { supersededBy: string } }).body.supersededBy).toBe('DEC-1');
  });

  it("DR3-5: 409 CHANGED reloads the detail, clears Set status, shows the notice above it and focuses it", async () => {
    const fake = fakeFor();
    renderApp(fake, '/decisions?d=DEC-3');
    const panel = await detail(/^DEC-3 /);
    fake.failNext('setDecisionStatus', (_req, f) => {
      const d = f.state.decisions.get('DEC-3') as DecisionDetail;
      const msg = d.thread.messages[1]!;
      const changed: DecisionDetail = {
        ...d,
        version: d.version + 1,
        thread: { ...d.thread, messages: [...d.thread.messages, { ...msg, ts: '1764200200.000300', ref: { ...msg.ref, ts: '1764200200.000300' } as typeof msg.ref, tags: ['new_since_reviewed'] }] },
        setStatus: { ...d.setStatus!, versionId: 31 },
      };
      f.state.decisions.set('DEC-3', changed);
      return apiError('CHANGED', { version: changed.version, changedBy: null, changedAt: null, item: changed });
    });
    await userEvent.click(within(panel).getByRole('radio', { name: t('set_status.unresolved') }));
    await userEvent.click(within(panel).getByRole('button', { name: t('action.save') }));
    const notice = await within(panel).findByText(t('reading.status_not_saved'));
    await waitFor(() => expect(document.activeElement).toBe(notice.closest('[tabindex="-1"]')));
    expect(within(panel).getAllByRole('radio').every((r) => r.getAttribute('aria-checked') === 'false')).toBe(true);
    expect(precedes(notice, within(panel).getByRole('radiogroup'))).toBe(true);
    expect(within(panel).getByText(t('thread.new_since_reviewed'))).toBeTruthy();
  });

  it('FR-DL-13: says "You weren\'t in this thread"', async () => {
    renderApp(fakeFor(), '/decisions?d=DEC-3');
    const panel = await detail(/^DEC-3 /);
    expect(within(panel).getByText(t('thread.not_in_thread'))).toBeTruthy();
  });

  it('a changed cited message shows "Changed since analysis" beside it', async () => {
    const fake = fakeFor();
    const d = fake.state.decisions.get('DEC-3')!;
    fake.state.decisions.set('DEC-3', { ...d, thread: { ...d.thread, messages: d.thread.messages.map((m, i) => (i === 0 ? { ...m, changedSinceAnalysis: true } : m)) } });
    renderApp(fake, '/decisions?d=DEC-3');
    const panel = await detail(/^DEC-3 /);
    const msg = (await within(panel).findByText('Should we add an optional flag to the sample response?')).closest('li') as HTMLElement;
    expect(within(msg).getByText(t('status.changed_since_analysis'))).toBeTruthy();
  });
});

describe('T1: stacked link chips and the deleted-thread notice (DR4-1, DR4-2)', () => {
  it('DR4-1: the earlier-state chip comes first, then each warning on its own line, with Confirm link and Reject', async () => {
    renderApp(fakeFor(), '/decisions?d=DEC-2');
    const panel = await detail(/^DEC-2 /);
    const rework = linkRow(panel, 21);
    const stack = rework.querySelector('.chip-stack') as HTMLElement;
    expect([...stack.querySelectorAll('li')].map((li) => li.textContent)).toEqual([
      t('link.rejected_earlier'),
      t('link.decision_changed'),
      t('link.pr_changed_since_rejected'),
    ]);
    expect(within(rework).getByRole('button', { name: t('action.confirm_link') })).toBeTruthy();
    expect(within(rework).getByRole('button', { name: t('action.reject_link') })).toBeTruthy();
    const merged = linkRow(panel, 22);
    expect([...(merged.querySelector('.chip-stack') as HTMLElement).querySelectorAll('li')].map((li) => li.textContent)).toEqual([
      t('link.confirmed_earlier'),
      t('link.decision_changed'),
    ]);
  });

  it('DR4-6: a linked closed PR keeps its classification text in a neutral chip', async () => {
    renderApp(fakeFor(), '/decisions?d=DEC-2');
    const closed = linkRow(await detail(/^DEC-2 /), 18);
    expect(within(closed).getByText(t('pr_state.closed_not_merged'))).toBeTruthy();
    expect((within(closed).getByText(t('classification.potentially_breaking')).closest('[data-variant]') as HTMLElement).dataset.variant).toBe('neutral');
  });

  it('DR4-2: a deleted thread replaces the quoted messages with one line; readings and Set status stay', async () => {
    renderApp(fakeFor(), '/decisions?d=DEC-4');
    const panel = await detail(/^DEC-4 /);
    expect(within(panel).getByText(t('thread.deleted_notice'))).toBeTruthy();
    expect(panel.querySelector('.messages')).toBeNull();
    expect(within(panel).getByText(t('reading.confirmed'))).toBeTruthy();
    expect(within(panel).getByRole('radiogroup')).toBeTruthy();
  });

  it('X9: a single deleted reply keeps its slot with "Deleted in Slack"', async () => {
    renderApp(fakeFor(), '/decisions?d=DEC-2');
    const panel = await detail(/^DEC-2 /);
    const items = [...(await waitFor(() => panel.querySelector('.messages') as HTMLElement)).querySelectorAll(':scope > li')];
    expect(items).toHaveLength(3);
    expect(within(items[1] as HTMLElement).getByText(t('thread.deleted_in_slack'))).toBeTruthy();
  });

  it('Confirm link sends the binding shown', async () => {
    const fake = fakeFor();
    renderApp(fake, '/decisions?d=DEC-2');
    const panel = await detail(/^DEC-2 /);
    await userEvent.click(within(linkRow(panel, 21)).getByRole('button', { name: t('action.confirm_link') }));
    await waitFor(() => expect(fake.callsTo('reviewLink')).toHaveLength(1));
    expect(fake.callsTo('reviewLink')[0]).toEqual({ params: { id: 6 }, body: { action: 'confirm', decisionVersionId: 60, threadObservationId: 61, prObservationId: 62, expectedVersion: 3, epoch: 1 } });
  });

  it('DR4-4: a refused link save reloads, shows the link notice above its buttons and focuses it', async () => {
    const fake = fakeFor();
    renderApp(fake, '/decisions?d=DEC-2');
    const panel = await detail(/^DEC-2 /);
    fake.failNext('reviewLink', (_req, f) => {
      const link = f.state.links.get(6)!;
      return apiError('CHANGED', { version: link.version, changedBy: null, changedAt: null, item: { ...link, binding: { ...link.binding, decisionVersionId: 63 } } });
    });
    await userEvent.click(within(linkRow(panel, 21)).getByRole('button', { name: t('action.reject_link') }));
    const notice = await within(panel).findByText(t('link.not_saved'));
    await waitFor(() => expect(document.activeElement).toBe(notice.closest('[tabindex="-1"]')));
    const rework = linkRow(panel, 21);
    expect(precedes(notice, within(rework).getByRole('button', { name: t('action.confirm_link') }))).toBe(true);
  });
});
