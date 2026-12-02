// InSync layout on the CAAC backend: My work (task cards, explicit "Catch me up") and Team activity
// (unfiltered updates for a time range). Rendered against the typed fake API.
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { FakeApi } from '../api/fake/fakeApi.ts';
import { NOW } from '../api/fake/seed.ts';
import { fmtTime } from '../lib/format.ts';
import { t } from '../lib/text.ts';
import { axeViolations, renderApp } from '../test/render.tsx';

const signedIn = () => new FakeApi({ personaId: 'pat' });

describe('My work', () => {
  it('is the landing screen and lists the tasks as cards', async () => {
    renderApp(signedIn(), '/');
    expect(await screen.findByRole('heading', { level: 1, name: `${t('mywork.hero_line1')} ${t('mywork.hero_line2')}` })).toBeTruthy();
    const group = await screen.findByRole('group', { name: t('mywork.tasks_title') });
    await waitFor(() => expect(within(group).getAllByRole('button').length).toBeGreaterThan(0));
    expect(screen.queryByRole('combobox', { name: t('nav.my_work') })).toBeNull();
  });

  it('waits for Catch me up before starting a catch-up', async () => {
    const fake = signedIn();
    renderApp(fake, '/my-work');
    const group = await screen.findByRole('group', { name: t('mywork.tasks_title') });
    const first = await within(group).findByRole('button', { name: /^GitHub · #1 / });
    await userEvent.click(first);
    expect(first.getAttribute('aria-pressed')).toBe('true');
    const go = await screen.findByRole('button', { name: t('mywork.catch_me_up') });
    expect(fake.callsTo('startCatchup')).toEqual([]);
    await userEvent.click(go);
    await screen.findByText(new RegExp(`^${t('catchup.updated', { time: fmtTime(NOW) })}`), undefined, { timeout: 3000 });
    expect(fake.callsTo('startCatchup')).toEqual([{ body: { taskId: 1 } }]);
    // The task cards reload after the run so "Last caught up" moves.
    await waitFor(() => expect(fake.callsTo('tasks').length).toBeGreaterThan(1));
  });

  it('shows the changes as a list beside the selected change, its evidence and its Slack discussion', async () => {
    renderApp(signedIn(), '/my-work?task=1');
    await userEvent.click(await screen.findByRole('button', { name: t('mywork.catch_me_up') }));
    const list = await screen.findByRole('list', { name: t('mywork.changes_label') }, { timeout: 3000 });
    const items = within(list).getAllByRole('button');
    expect(items.length).toBeGreaterThan(1);
    expect(items[0]!.getAttribute('aria-current')).toBe('true');
    const detailTitle = () => document.querySelector('article.change-detail h3')?.textContent;
    const firstTitle = detailTitle();
    await userEvent.click(items[1]!);
    expect(items[1]!.getAttribute('aria-current')).toBe('true');
    expect(detailTitle()).not.toBe(firstTitle);
    expect(screen.getByRole('group', { name: t('card.section.evidence') })).toBeTruthy();
    expect(screen.getByRole('heading', { level: 2, name: t('mywork.from_slack') })).toBeTruthy();
    expect(await axeViolations()).toEqual([]);
  });

  it('"Why did this change?" moves to the Slack discussion and opens its source', async () => {
    renderApp(signedIn(), '/my-work?task=1');
    await userEvent.click(await screen.findByRole('button', { name: t('mywork.catch_me_up') }));
    const why = await screen.findByRole('button', { name: t('mywork.why_changed') }, { timeout: 3000 });
    await userEvent.click(why);
    const heading = screen.getByRole('heading', { level: 2, name: t('mywork.from_slack') });
    expect(document.activeElement).toBe(heading);
    const toggle = screen.queryByRole('button', { name: t('mywork.hide_slack') });
    if (toggle) expect(toggle.getAttribute('aria-expanded')).toBe('true'); // only when the change has a linked thread
  });

  it('confirms the suggested Slack-to-PR link from the From Slack card', async () => {
    const fake = signedIn();
    renderApp(fake, '/my-work?task=1');
    await userEvent.click(await screen.findByRole('button', { name: t('mywork.catch_me_up') }));
    const list = await screen.findByRole('list', { name: t('mywork.changes_label') }, { timeout: 3000 });
    const slack = () => screen.getByRole('region', { name: t('mywork.from_slack') });
    // Pick a change whose linked discussion can be confirmed here.
    let confirm: HTMLElement | null = null;
    for (const item of within(list).getAllByRole('button')) {
      await userEvent.click(item);
      confirm = await within(slack()).findByRole('button', { name: t('action.confirm_link') }).catch(() => null);
      if (confirm && confirm.getAttribute('aria-disabled') !== 'true') break;
      confirm = null;
    }
    expect(confirm).not.toBeNull();
    await userEvent.click(confirm!);
    await waitFor(() => expect(fake.callsTo('reviewLink')).toHaveLength(1));
    expect(fake.callsTo('reviewLink')[0]).toMatchObject({ body: { action: 'confirm' } });
  });

  it('has no axe violations', async () => {
    renderApp(signedIn(), '/my-work');
    await screen.findByRole('group', { name: t('mywork.tasks_title') });
    expect(await axeViolations()).toEqual([]);
  });
});

describe('Team activity', () => {
  it('lists every update for the chosen time range, defaulting to the last 7 days', async () => {
    const fake = signedIn();
    renderApp(fake, '/team-activity');
    expect(await screen.findByRole('heading', { level: 1, name: t('nav.team_activity') })).toBeTruthy();
    expect(screen.getByText(t('team.lead'))).toBeTruthy();
    expect(await screen.findByRole('link', { name: /#12 Rename a sample field/ })).toBeTruthy();
    expect(screen.getByRole('radio', { name: t('team.range_week') }).getAttribute('aria-checked')).toBe('true');
    const firstSince = (fake.callsTo('updates').at(-1) as { query: { since: string } }).query.since;
    await userEvent.click(screen.getByRole('radio', { name: t('team.range_day') }));
    await waitFor(() => expect((fake.callsTo('updates').at(-1) as { query: { since: string } }).query.since > firstSince).toBe(true));
  });

  it('groups updates by source: GitHub pull requests, then one group per Slack channel', async () => {
    renderApp(signedIn(), '/team-activity');
    const github = await screen.findByRole('region', { name: new RegExp(t('team.github_heading')) });
    expect(within(github).getByRole('link', { name: /#12 Rename a sample field/ })).toBeTruthy();
    expect(screen.getByRole('region', { name: new RegExp(t('team.slack_heading', { channel: 'sample-api' })) })).toBeTruthy();
    expect(screen.getByRole('region', { name: new RegExp(t('team.slack_heading', { channel: 'sample-ui' })) })).toBeTruthy();
    expect(screen.getByText(t('team.stat_prs')).nextElementSibling?.textContent).toBe('5');
  });

  it('shows the decision a PR or thread already points to, with a link to it', async () => {
    renderApp(signedIn(), '/team-activity');
    const github = await screen.findByRole('region', { name: new RegExp(t('team.github_heading')) });
    const pr12 = within(github).getByRole('link', { name: /#12 Rename a sample field/ }).closest('li') as HTMLElement;
    expect(within(pr12).getByText(t('team.discussed_in'))).toBeTruthy();
    expect(within(pr12).getByRole('link', { name: /^DEC-1 · / }).getAttribute('href')).toBe('/decisions?d=DEC-1');
    const api = screen.getByRole('region', { name: new RegExp(t('team.slack_heading', { channel: 'sample-api' })) });
    const thread = within(api).getByText(/^DEC-1 · /).closest('li') as HTMLElement;
    expect(within(thread).getByRole('link', { name: t('team.open_decision') }).getAttribute('href')).toBe('/decisions?d=DEC-1');
    expect(within(thread).getByRole('link', { name: t('team.open_slack') }).getAttribute('href')).toMatch(/^https:\/\/sample\.slack\.com\//);
  });

  it('highlights decisions, unresolved discussions, code changes and pending reviews, each with evidence links', async () => {
    renderApp(signedIn(), '/team-activity');
    const code = await screen.findByRole('region', { name: t('team.card_code') });
    expect(within(code).getAllByRole('link', { name: new RegExp(t('team.evidence_github')) }).length).toBeGreaterThan(0);
    const decisions = screen.getByRole('region', { name: t('team.card_decisions') });
    const unresolved = screen.getByRole('region', { name: t('team.card_unresolved') });
    expect(decisions).toBeTruthy();
    expect(unresolved).toBeTruthy();
    // Every decision item links to its Slack thread and keeps its own status chips.
    const items = () => [...decisions.querySelectorAll<HTMLElement>('.highlight-item'), ...unresolved.querySelectorAll<HTMLElement>('.highlight-item')];
    await waitFor(() => expect(items().length).toBeGreaterThan(0));
    for (const item of items()) {
      expect(within(item).getByRole('link', { name: new RegExp(t('team.evidence_slack')) }).getAttribute('href')).toMatch(/^https:\/\/sample\.slack\.com\//);
    }
    const next = screen.getByRole('region', { name: t('team.card_next') });
    await waitFor(() => expect(within(next).getAllByRole('link', { name: new RegExp(t('team.open_review')) }).length).toBeGreaterThan(0));
    expect(screen.getByRole('note').textContent).toContain(t('team.notice'));
  });

  it('filters by source', async () => {
    renderApp(signedIn(), '/team-activity');
    await screen.findByRole('region', { name: new RegExp(t('team.github_heading')) });
    await userEvent.click(screen.getByRole('radio', { name: t('team.source_slack') }));
    expect(screen.queryByRole('region', { name: new RegExp(t('team.github_heading')) })).toBeNull();
    expect(screen.getByRole('region', { name: new RegExp(t('team.slack_heading', { channel: 'sample-api' })) })).toBeTruthy();
    await userEvent.click(screen.getByRole('radio', { name: t('team.source_github') }));
    expect(screen.getByRole('region', { name: new RegExp(t('team.github_heading')) })).toBeTruthy();
    expect(screen.queryByRole('region', { name: new RegExp(t('team.slack_heading', { channel: 'sample-api' })) })).toBeNull();
  });

  it('is reachable from the navigation and has no axe violations', async () => {
    renderApp(signedIn(), '/my-work');
    const nav = await screen.findByRole('navigation');
    await userEvent.click(within(nav).getByRole('link', { name: t('nav.team_activity') }));
    await screen.findByRole('link', { name: /#12 Rename a sample field/ });
    expect(await axeViolations()).toEqual([]);
  });
});
