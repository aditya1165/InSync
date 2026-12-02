// Dependencies (design §13.1 restated contracts: ASN-03 F2 list + "Selected mapping details" incl.
// response identifiers, UD-13; SM-5 actions come from allowedActions; K-2 no Verify on an outdated mapping).
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { FakeApi } from '../api/fake/fakeApi.ts';
import { t } from '../lib/text.ts';
import { renderApp } from '../test/render.tsx';

const fakeFor = () => new FakeApi({ personaId: 'pat' });
const panel = () => screen.findByRole('complementary', { name: t('mapping.details') });

describe('Dependencies', () => {
  it('lists mappings with their status chips', async () => {
    renderApp(fakeFor(), '/dependencies');
    const card = await screen.findByRole('button', { name: /^SampleCard/ });
    expect(within(card).getByText(t('mapping.verified'))).toBeTruthy();
    expect(within(screen.getByRole('button', { name: /^SampleList/ })).getByText(t('mapping.outdated'))).toBeTruthy();
  });

  it('shows the selected mapping details, including response identifiers (UD-13)', async () => {
    renderApp(fakeFor(), '/dependencies?m=cmp-card');
    const details = await panel();
    for (const key of ['mapping.paths', 'mapping.endpoints', 'mapping.response_identifiers', 'mapping.tasks'] as const) {
      expect(within(details).getByText(t(key))).toBeTruthy();
    }
    expect(within(details).getByText('src/SampleCard.tsx')).toBeTruthy();
    expect(within(details).getByText('GET /samples/{id}')).toBeTruthy();
    expect(within(details).getByText('useSample')).toBeTruthy();
    expect(within(details).getByText('#1')).toBeTruthy();
    expect(within(details).getByText(t('mapping.verified_by', { name: 'Riley', date: 'Nov 23' }))).toBeTruthy();
  });

  it('offers exactly the API actions: an outdated mapping has no Verify (K-2)', async () => {
    renderApp(fakeFor(), '/dependencies?m=cmp-list');
    const details = await panel();
    expect(within(within(details).getByRole('group')).getAllByRole('button').map((b) => b.textContent)).toEqual([t('action.edit_mapping'), t('action.remove_mapping')]);
    expect(within(details).getByText('A response identifier changed since it was verified.')).toBeTruthy();
  });

  it('Mark not verified sends the version shown', async () => {
    const fake = fakeFor();
    renderApp(fake, '/dependencies?m=cmp-card');
    const details = await panel();
    await userEvent.click(within(details).getByRole('button', { name: t('action.unverify_mapping') }));
    await waitFor(() => expect(within(details).getByText(t('mapping.not_verified'))).toBeTruthy());
    expect(fake.callsTo('verifyMapping')).toEqual([{ params: { id: 'cmp-card' }, body: { action: 'unverify', expectedVersion: 5, epoch: 1 } }]);
  });

  it('edits a mapping and saves a valid request', async () => {
    const fake = fakeFor();
    renderApp(fake, '/dependencies?m=cmp-list');
    const details = await panel();
    await userEvent.click(within(details).getByRole('button', { name: t('action.edit_mapping') }));
    const ids = within(details).getAllByLabelText(t('mapping.response_identifiers'))[0] as HTMLInputElement;
    await userEvent.clear(ids);
    await userEvent.type(ids, 'samples, sampleRows');
    await userEvent.click(within(details).getByRole('button', { name: t('action.save') }));
    await waitFor(() => expect(fake.callsTo('updateMapping')).toHaveLength(1));
    expect(fake.callsTo('updateMapping')[0]).toEqual({
      params: { id: 'cmp-list' },
      body: { name: 'SampleList', paths: ['src/SampleList.tsx'], endpoints: [{ method: 'GET', pathTemplate: '/samples', responseIdentifiers: ['samples', 'sampleRows'] }], taskIds: [1], expectedVersion: 4, epoch: 1 },
    });
    expect(fake.violations).toEqual([]);
    expect(await within(details).findByText('sampleRows')).toBeTruthy();
  });

  it('adds a mapping', async () => {
    const fake = fakeFor();
    renderApp(fake, '/dependencies');
    await userEvent.click(await screen.findByRole('button', { name: t('card.add_mapping') }));
    const details = await panel();
    await userEvent.type(within(details).getByLabelText(t('mapping.paths')), 'src/SampleBadge.tsx');
    await userEvent.type(within(details).getAllByLabelText(t('mapping.endpoints'))[1] as HTMLElement, '/samples/{{id}/badge'); // user-event: "{{" types a literal brace
    await userEvent.type(within(details).getAllByLabelText(t('mapping.response_identifiers'))[0] as HTMLElement, 'badge');
    await userEvent.type(within(details).getByLabelText(t('mapping.tasks')), '1');
    await userEvent.click(within(details).getByRole('button', { name: t('action.save') }));
    await waitFor(() => expect(fake.callsTo('createMapping')).toHaveLength(1));
    expect(fake.callsTo('createMapping')[0]).toEqual({
      body: { name: 'SampleBadge', paths: ['src/SampleBadge.tsx'], endpoints: [{ method: 'GET', pathTemplate: '/samples/{id}/badge', responseIdentifiers: ['badge'] }], taskIds: [1], epoch: 1 },
    });
    expect(await screen.findByRole('button', { name: /^SampleBadge/ })).toBeTruthy();
  });

  it('marks invalid fields instead of sending an invalid request', async () => {
    const fake = fakeFor();
    renderApp(fake, '/dependencies');
    await userEvent.click(await screen.findByRole('button', { name: t('card.add_mapping') }));
    const details = await panel();
    await userEvent.click(within(details).getByRole('button', { name: t('action.save') }));
    expect(within(details).getByLabelText(t('mapping.paths')).getAttribute('aria-invalid')).toBe('true');
    expect(fake.callsTo('createMapping')).toHaveLength(0);
  });
});
