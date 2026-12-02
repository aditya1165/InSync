// Catch-up (design §13.3 rows "Catch-up, no task picked", "Catch-up run", "no mapping", "PR-state
// label", "AI budget reached", "Evidence panel", "Any save"; D1, D3, D5, D6, DR3-3, DR3-4, DR4-3,
// DR4-4, DR4-6). Rendered against the typed fake API.
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { ImpactCard } from '#shared/dto/cards.ts';
import { label } from '#shared/vocabulary.ts';
import { FakeApi, apiError } from '../api/fake/fakeApi.ts';
import { NOW, partialNotice } from '../api/fake/seed.ts';
import { ApiError } from '../api/types.ts';
import { fmtDate, fmtTime } from '../lib/format.ts';
import { t } from '../lib/text.ts';
import { announcements, precedes, renderApp } from '../test/render.tsx';

const signedIn = (o: ConstructorParameters<typeof FakeApi>[0] = {}) => new FakeApi({ personaId: 'pat', ...o });
const A = '12:cmp-card';
const B = '15:cmp-card';
const C = '18:cmp-card';
const cardEl = (id: string) => document.querySelector(`[data-card-id="${id}"]`) as HTMLElement | null;
const cardOrder = () => [...document.querySelectorAll('[data-card-id]')].map((e) => e.getAttribute('data-card-id'));
const toggle = (prNumber: number) => screen.getByRole('button', { name: new RegExp(`^#${prNumber} `) });

async function runTask(fake: FakeApi, taskId = 1) {
  renderApp(fake, `/catchup?task=${taskId}`);
  await screen.findByText(new RegExp(`^${t('catchup.updated', { time: fmtTime(NOW) })}`), undefined, { timeout: 3000 });
}

async function expand(prNumber: number) {
  const b = await screen.findByRole('button', { name: new RegExp(`^#${prNumber} `) });
  if (b.getAttribute('aria-expanded') !== 'true') await userEvent.click(b);
  return document.getElementById(b.getAttribute('aria-controls') ?? '') as HTMLElement;
}

describe('Catch-up: no task picked', () => {
  it('asks to pick a task, with the picker focused', async () => {
    renderApp(signedIn(), '/catchup');
    const prompt = await screen.findByText(/^Pick one of your tasks to see what changed since /);
    expect(prompt.textContent).toMatch(/^Pick one of your tasks to see what changed since \w{3} \d{1,2}\.$/);
    const picker = screen.getByRole('combobox', { name: t('nav.catchup') });
    await waitFor(() => expect(document.activeElement).toBe(picker));
  });

  it('says when the persona has no tasks, with See all updates', async () => {
    renderApp(new FakeApi({ personaId: 'riley' }), '/catchup');
    expect(await screen.findByText(t('catchup.no_tasks', { persona: 'Riley', repo: 'sample-owner/sample-repo' }))).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: t('catchup.see_all_updates') }));
    expect(await screen.findByRole('link', { name: /#12 Rename a sample field/ })).toBeTruthy();
  });

  it('picking a task starts a catch-up', async () => {
    const fake = signedIn();
    renderApp(fake, '/catchup');
    const picker = await screen.findByRole('combobox', { name: t('nav.catchup') });
    await waitFor(() => expect(within(picker).getAllByRole('option').length).toBeGreaterThan(1)); // the tasks load after the picker
    await userEvent.selectOptions(picker, '1');
    await screen.findByText(new RegExp(`^${t('catchup.updated', { time: fmtTime(NOW) })}`), undefined, { timeout: 3000 });
    expect(fake.callsTo('startCatchup')).toEqual([{ body: { taskId: 1 } }]);
  });
});

describe('Catch-up run', () => {
  it('shows the stage strip with the active stage while running, and card skeletons', async () => {
    const fake = signedIn();
    fake.state.pollLimit = 2;
    renderApp(fake, '/catchup?task=1');
    // Read the text inside the wait: the run keeps polling, and the first running stage moves on.
    await waitFor(() => expect(document.querySelector('.stage-strip [aria-current="step"]')?.textContent).toContain(t('stage.reading_sources')));
    expect(document.querySelectorAll('.card-skeleton').length).toBeGreaterThan(0);
    expect(document.querySelector('[aria-busy="true"]')).not.toBeNull();
  });

  it('ranks cards and shows the freshness and coverage line (N of M only when N < M)', async () => {
    await runTask(signedIn());
    expect(cardOrder()).toEqual([A, B, C]);
    const line = screen.getByText(new RegExp(`^${t('catchup.updated', { time: fmtTime(NOW) })}`));
    expect(line.textContent).toBe(
      [t('catchup.updated', { time: fmtTime(NOW) }), t('catchup.slack_coverage', { date: 'Nov 26' }), t('catchup.known_threads', { refreshed: 10, total: 11 })].join(' · '),
    );
    expect(document.querySelector('.stage-strip')).toBeNull();
  });

  it('omits "N of M" when every known thread was refreshed', async () => {
    const fake = signedIn();
    fake.state.plans.get(1)!.knownThreads = { refreshed: 11, total: 11 };
    await runTask(fake);
    expect(screen.queryByText(/known decision threads refreshed/)).toBeNull();
  });

  it('D9: the live region announces stages, arriving cards and the end of the run', async () => {
    await runTask(signedIn());
    const said = announcements();
    expect(said).toContain(t('live.stage_done', { stage: t('stage.resolving_task') }));
    expect(said.some((s) => /new card\(s\)$/.test(s))).toBe(true);
    expect(said).toContain(t('live.run_done'));
  });

  it('§14.25: a card the person expanded never moves while later cards arrive (D3)', async () => {
    const fake = signedIn();
    fake.state.plans.get(1)!.arrival = [B, A, C];
    fake.state.pollLimit = 4;
    renderApp(fake, '/catchup?task=1');
    await expand(15);
    expect(cardOrder()).toEqual([B]);
    fake.state.pollLimit = null;
    await screen.findByText(new RegExp(`^${t('catchup.updated', { time: fmtTime(NOW) })}`), undefined, { timeout: 3000 });
    expect(cardOrder()[0]).toBe(B);
    expect(cardOrder()).toHaveLength(3);
    expect(toggle(15).getAttribute('aria-expanded')).toBe('true');
  });

  it('without an expanded card, a higher-ranked card inserts above (relevance order)', async () => {
    const fake = signedIn();
    fake.state.plans.get(1)!.arrival = [B, A, C];
    await runTask(fake);
    expect(cardOrder()).toEqual([A, B, C]);
  });

  it('D3: the explanation shows "Drafting explanation…" until it arrives', async () => {
    const fake = signedIn();
    fake.state.pollLimit = 4;
    renderApp(fake, '/catchup?task=1');
    const body = await expand(12);
    expect(within(body).getByText(t('card.drafting'))).toBeTruthy();
    fake.state.pollLimit = null;
    await waitFor(() => expect(within(body).queryByText(t('card.drafting'))).toBeNull(), { timeout: 3000 });
    expect(within(body).getByText(/The component reads sample\.old_label/)).toBeTruthy();
  });

  it('says when nothing changed, with See all updates (N)', async () => {
    await runTask(signedIn(), 3);
    expect(screen.getByText(t('catchup.empty', { task: 'Polish the sample list', date: fmtDate(new Date(Date.parse(NOW) - 3 * 86_400_000).toISOString()) }))).toBeTruthy();
    expect(await screen.findByRole('button', { name: /^See all updates \(\d+\)$/ })).toBeTruthy();
  });

  it('a failed run shows all updates without AI, and Retry', async () => {
    const fake = signedIn();
    fake.state.plans.get(1)!.status = 'failed';
    renderApp(fake, '/catchup?task=1');
    expect(await screen.findByText(t('catchup.failed'), undefined, { timeout: 3000 })).toBeTruthy();
    expect(await screen.findByRole('link', { name: /#12 Rename a sample field/ })).toBeTruthy();
    fake.state.plans.get(1)!.status = 'ready';
    await userEvent.click(screen.getByRole('button', { name: t('action.retry') }));
    await screen.findByText(new RegExp(`^${t('catchup.updated', { time: fmtTime(NOW) })}`), undefined, { timeout: 3000 });
    expect(fake.callsTo('startCatchup')).toHaveLength(2);
  });

  it('an interrupted run (404 after a restart) offers Retry', async () => {
    const fake = signedIn();
    fake.state.pollLimit = 2;
    renderApp(fake, '/catchup?task=1');
    await waitFor(() => expect(document.querySelector('.stage-strip')).not.toBeNull());
    fake.restart();
    expect(await screen.findByText(t('catchup.interrupted'), undefined, { timeout: 3000 })).toBeTruthy();
    fake.state.pollLimit = null;
    await userEvent.click(screen.getByRole('button', { name: t('action.retry') }));
    await screen.findByText(new RegExp(`^${t('catchup.updated', { time: fmtTime(NOW) })}`), undefined, { timeout: 3000 });
  });

  it('an interrupted custom run retries from its own date (§14.85, client half)', async () => {
    const fake = signedIn();
    renderApp(fake, '/catchup?task=1');
    await screen.findByText(new RegExp(`^${t('catchup.updated', { time: fmtTime(NOW) })}`), undefined, { timeout: 3000 });
    fake.state.pollLimit = 1;
    const since = screen.getByLabelText(t('catchup.custom_range'));
    await userEvent.clear(since);
    await userEvent.type(since, '2026-11-20');
    await userEvent.click(screen.getByRole('button', { name: t('action.refresh') }));
    await waitFor(() => expect(fake.callsTo('startCatchup')).toHaveLength(2));
    fake.restart();
    await screen.findByText(t('catchup.interrupted'), undefined, { timeout: 3000 });
    fake.state.pollLimit = null;
    await userEvent.click(screen.getByRole('button', { name: t('action.retry') }));
    await waitFor(() => expect(fake.callsTo('startCatchup')).toHaveLength(3));
    const [, second, third] = fake.callsTo('startCatchup') as Array<{ body: { since?: string } }>;
    expect(second?.body.since).toBeDefined();
    expect(third?.body.since).toBe(second?.body.since);
  });
});

describe('Catch-up: banners and special cards', () => {
  it('DR3-3 / §14.47: one Partial banner lists each reason once, with one Refresh', async () => {
    const fake = signedIn();
    const plan = fake.state.plans.get(1)!;
    plan.status = 'partial';
    plan.notices = [partialNotice(['github_unreachable', 'slack_history_too_long'])];
    await runTask(fake);
    const banners = document.querySelectorAll('[data-notice="partial"]');
    expect(banners).toHaveLength(1);
    const banner = banners[0] as HTMLElement;
    expect([...banner.querySelectorAll('p')].map((p) => p.textContent)).toEqual([
      t('partial.heading'),
      t('partial.github_unreachable'),
      t('partial.slack_history_too_long'),
      t('partial.nothing_skipped', { date: 'Nov 26' }),
    ]);
    expect(within(banner).getAllByRole('button', { name: t('action.refresh') })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: t('action.refresh') })).toHaveLength(1);
    expect(announcements().join(' ')).toContain(t('partial.github_unreachable'));
  });

  it('Refresh keeps the start of a custom Partial window', async () => {
    const fake = signedIn();
    await runTask(fake);
    const plan = fake.state.plans.get(1)!;
    plan.status = 'partial';
    plan.notices = [partialNotice(['slack_history_too_long'])];
    const since = screen.getByLabelText(t('catchup.custom_range'));
    await userEvent.type(since, '2026-11-20');
    await userEvent.click(screen.getByRole('button', { name: t('action.refresh') }));
    const reason = await screen.findByText(t('partial.slack_history_too_long'), undefined, { timeout: 3000 });
    await userEvent.click(within(reason.closest('[data-notice="partial"]') as HTMLElement).getByRole('button', { name: t('action.refresh') }));
    const [, first, resumed] = fake.callsTo('startCatchup') as Array<{ body: { since?: string } }>;
    expect(first?.body.since).toBeDefined();
    expect(resumed?.body.since).toBe(first?.body.since);
  });

  it('§14.47: a no-mapping run shows only its card, with Add a mapping and See all updates', async () => {
    await runTask(signedIn(), 2);
    expect(document.querySelector('[data-notice="partial"]')).toBeNull();
    expect(screen.getByText(t('card.limited_task_context'))).toBeTruthy();
    expect(screen.getByRole('link', { name: t('card.add_mapping') }).getAttribute('href')).toBe('/dependencies');
    expect(screen.getByRole('button', { name: t('catchup.see_all_updates') })).toBeTruthy();
  });

  it('the AI budget banner keeps rule facts', async () => {
    const fake = signedIn();
    fake.state.plans.get(1)!.notices = [{ kind: 'budget_paused', label: label('budget.paused') }];
    await runTask(fake);
    // The banner, and the polite live region announcing it.
    expect(within(screen.getByRole('main')).getByText(t('budget.paused'))).toBeTruthy();
    expect(cardOrder()).toEqual([A, B, C]);
  });

  it('DR3-4: a dropped explanation keeps the card facts in place', async () => {
    await runTask(signedIn());
    const body = await expand(18);
    expect(within(body).getByText(t('card.explanation_dropped'))).toBeTruthy();
    expect(within(body).getByText(t('change.possible_rename', { old: 'old_label', new: 'new_label' }))).toBeTruthy();
    expect(cardOrder()).toEqual([A, B, C]);
  });

  it('DR4-6 / UD-27: PR-state labels, with the classification neutral beside a closed PR', async () => {
    await runTask(signedIn());
    const a = cardEl(A)!;
    const c = cardEl(C)!;
    expect(within(a).getByText(t('pr_state.may_affect_open'))).toBeTruthy();
    expect(within(c).getByText(t('pr_state.closed_not_merged'))).toBeTruthy();
    const chipOf = (root: HTMLElement) => within(root).getByText(t('classification.potentially_breaking')).closest('[data-variant]') as HTMLElement;
    expect(chipOf(a).dataset.variant).toBe('caution');
    expect(chipOf(c).dataset.variant).toBe('neutral');
  });
});

describe('Change card content', () => {
  it('orders the rows Evidence → Why this matters → Discussion → Next actions → buttons', async () => {
    await runTask(signedIn());
    const body = await expand(12);
    const headings = within(body).getAllByRole('heading').map((h) => h.textContent);
    expect(headings).toEqual([t('card.section.evidence'), t('card.section.why'), t('card.section.discussion'), t('card.section.next_actions')]);
    const nextActions = within(body).getByText(t('card.section.next_actions'));
    expect(precedes(nextActions, within(body).getByRole('button', { name: t('action.confirm') }))).toBe(true);
    expect(within(body).getByText(t('card.no_code_modified'))).toBeTruthy();
  });

  it('D5: shows the inline excerpt above the buttons, and Open original is secondary', async () => {
    await runTask(signedIn());
    const body = await expand(12);
    const line = await within(body).findByText("const title = sample.old_label || 'Untitled';", undefined, { timeout: 3000 });
    expect(precedes(line, within(body).getByRole('button', { name: t('action.confirm') }))).toBe(true);
    expect(within(body).getAllByRole('link', { name: t('evidence.open_original') }).length).toBeGreaterThan(0);
  });

  it('labels the AI explanation and states its classification and certainty', async () => {
    await runTask(signedIn());
    const body = await expand(12);
    expect(within(body).getByText(t('uncertainty.ai_suggestion'))).toBeTruthy();
    expect(within(body).getByText(t('certainty.cited'))).toBeTruthy();
    expect(within(cardEl(A)!).getByText(t('card.updated_since_review'))).toBeTruthy();
  });

  it('D1: next actions are an advisory list with links, no checkboxes', async () => {
    await runTask(signedIn());
    const body = await expand(12);
    expect(within(body).getByText(t('next_action.check_response_fields'))).toBeTruthy();
    expect(within(body).getByRole('button', { name: t('next_action.open_diff') })).toBeTruthy();
    expect(within(body).queryAllByRole('checkbox')).toHaveLength(0);
    await userEvent.click(within(body).getByRole('button', { name: t('next_action.open_diff') }));
    expect(await within(body).findByText('@@ -100,4 +100,4 @@')).toBeTruthy();
  });

  it('§14.44: the discussion row shows the decision state and the link headline the other surfaces show', async () => {
    await runTask(signedIn());
    const body = await expand(12);
    expect(within(body).getByText(t('status.changed_since_confirmed'))).toBeTruthy();
    expect(within(body).getByText(t('link.headline_decision_changed'))).toBeTruthy();
    expect(within(body).getByText(t('confidence.high'))).toBeTruthy();
  });

  it('§14.12 (client half): Show full evidence posts "expanded full evidence"', async () => {
    const fake = signedIn();
    await runTask(fake);
    const body = await expand(12);
    await userEvent.click(within(body).getByRole('button', { name: t('evidence.expand_full') }));
    await waitFor(() => expect(fake.state.studyEvents).toEqual([{ event: 'expanded_full_evidence', subjectIds: ['assessment:9'] }]));
  });
});

describe('Reviewing a card', () => {
  it('§14.26: Confirm is enabled without opening the full evidence', async () => {
    await runTask(signedIn());
    const body = await expand(12);
    expect(within(body).getByRole('button', { name: t('action.confirm') }).getAttribute('aria-disabled')).toBeNull();
  });

  it('Confirm saves inline: "Confirmed by you" with Undo; Undo restores the review buttons', async () => {
    const fake = signedIn();
    await runTask(fake);
    const body = await expand(12);
    await userEvent.click(within(body).getByRole('button', { name: t('action.confirm') }));
    expect(await within(body).findByText(t('save.confirmed_by_you'))).toBeTruthy();
    expect(fake.callsTo('reviewItemAction')).toEqual([{ params: { id: 21 }, body: { action: 'confirm', assessmentId: 9, expectedVersion: 2, epoch: 1 } }]);
    await userEvent.click(within(body).getByRole('button', { name: t('action.undo') }));
    expect(await within(body).findByRole('button', { name: t('action.confirm') })).toBeTruthy();
    expect(fake.violations).toEqual([]);
  });

  it('Remind later sends the preset and the browser time zone', async () => {
    const fake = signedIn();
    await runTask(fake);
    const body = await expand(12);
    await userEvent.click(within(body).getByRole('button', { name: t('action.remind_later') }));
    await userEvent.click(within(body).getByRole('button', { name: t('remind.tomorrow_0900') }));
    await within(body).findByText(/^Reminder set for /);
    const [call] = fake.callsTo('reviewItemAction') as Array<{ body: { remindPreset: string; timeZone: string } }>;
    expect(call?.body.remindPreset).toBe('tomorrow_0900');
    expect(call?.body.timeZone).toBe(Intl.DateTimeFormat().resolvedOptions().timeZone);
  });

  it('DR4-4: a refused save (409 CHANGED) reloads the card in place, shows the card notice and focuses it', async () => {
    const fake = signedIn();
    await runTask(fake);
    const body = await expand(12);
    fake.failNext('reviewItemAction', (_req, f) => {
      const current = f.findImpact(21) as ImpactCard;
      return apiError('CHANGED', { version: 3, changedBy: null, changedAt: null, item: { ...current, impact: { ...current.impact, assessmentId: 99 }, review: { ...current.review, version: 3 } } });
    });
    await userEvent.click(within(body).getByRole('button', { name: t('action.confirm') }));
    const notice = await within(cardEl(A)!).findByText(t('save.card_not_saved'));
    await waitFor(() => expect(document.activeElement).toBe(notice.closest('[tabindex="-1"]')));
    expect(cardOrder()).toEqual([A, B, C]);
    await userEvent.click(within(cardEl(A)!).getByRole('button', { name: t('action.confirm') }));
    const calls = fake.callsTo('reviewItemAction') as Array<{ body: { assessmentId: number; expectedVersion: number } }>;
    expect(calls[1]?.body).toMatchObject({ assessmentId: 99, expectedVersion: 3 });
  });

  it('a conflict shows "<name> changed this at <time>. Reloaded."', async () => {
    const fake = signedIn();
    await runTask(fake);
    const body = await expand(12);
    fake.failNext('reviewItemAction', (_req, f) => apiError('CONFLICT', { version: 3, changedBy: { personaId: 'riley', displayName: 'Riley' }, changedAt: NOW, item: f.findImpact(21) }));
    await userEvent.click(within(body).getByRole('button', { name: t('action.confirm') }));
    expect(await within(body).findByText(t('save.conflict', { name: 'Riley', time: fmtTime(NOW) }))).toBeTruthy();
  });

  it('a network failure shows "Couldn\'t save." with Retry, and Retry saves', async () => {
    const fake = signedIn();
    await runTask(fake);
    const body = await expand(12);
    fake.failNext('reviewItemAction', new ApiError('NETWORK', 0, 'offline'));
    await userEvent.click(within(body).getByRole('button', { name: t('action.confirm') }));
    expect(await within(body).findByText(t('save.network'))).toBeTruthy();
    await userEvent.click(within(body).getByRole('button', { name: t('action.retry') }));
    expect(await within(body).findByText(t('save.confirmed_by_you'))).toBeTruthy();
  });

  it('D6: when every item is resolved or snoozed, "You\'re caught up" shows the person\'s own counts', async () => {
    const fake = signedIn();
    for (const id of [22, 23]) {
      const card = fake.findImpact(id)!;
      fake.state.plans.get(1)!.cards = fake.state.plans.get(1)!.cards.map((c) =>
        c.cardId === card.cardId ? { ...card, evidenceState: 'available', allowedActions: [{ action: 'confirm', enabled: true, reason: null, options: null }, { action: 'not_relevant', enabled: true, reason: null, options: null }] } : c,
      );
    }
    await runTask(fake);
    await userEvent.click(within(await expand(12)).getByRole('button', { name: t('action.confirm') }));
    await userEvent.click(within(await expand(15)).getByRole('button', { name: t('action.confirm') }));
    await userEvent.click(within(await expand(18)).getByRole('button', { name: t('action.not_relevant') }));
    const heading = await screen.findByRole('heading', { name: t('catchup.caught_up', { task: 'Show the sample card' }) });
    const summary = heading.closest('section') as HTMLElement;
    expect(within(summary).getByText(`${t('catchup.caught_up_reviewed', { count: 3 })}: ${t('catchup.caught_up_confirmed', { count: 2 })}, ${t('catchup.caught_up_not_relevant', { count: 1 })}`)).toBeTruthy();
    expect(within(summary).getByRole('button', { name: t('catchup.next_task') })).toBeTruthy();
    expect(within(summary).getByRole('link', { name: t('nav.review_queue') })).toBeTruthy();
  });
});

describe('Evidence re-check (T2: DR4-3) and unavailable evidence (DR3-8)', () => {
  it('re-checks an expired card at once: "Checking evidence…" with aria-busy, then enables silently', async () => {
    const fake = signedIn();
    const release = fake.hold('evidence');
    await runTask(fake);
    const card = cardEl(B)!;
    await waitFor(() => expect(within(card).getAllByText(t('evidence.checking')).length).toBeGreaterThan(0));
    const body = await expand(15);
    const confirm = within(body).getByRole('button', { name: t('action.confirm') });
    expect(confirm.getAttribute('aria-disabled')).toBe('true');
    expect(within(body).getByRole('group').getAttribute('aria-busy')).toBe('true');
    release();
    await waitFor(() => expect(within(body).getByRole('button', { name: t('action.confirm') }).getAttribute('aria-disabled')).toBeNull());
    expect(within(card).queryByText(t('evidence.checking'))).toBeNull();
    expect(announcements()).not.toContain(t('evidence.recheck_failed'));
    expect(fake.callsTo('evidence').length).toBeGreaterThan(0);
  });

  it('a failed re-check shows "Evidence unavailable: retry first" and announces it (T4)', async () => {
    const fake = signedIn();
    fake.setEvidenceUnavailable({ kind: 'pr', number: 15 });
    await runTask(fake);
    const body = await expand(15);
    await waitFor(() => expect(within(body).getByText(t('evidence.unavailable_retry_first'))).toBeTruthy());
    expect(within(body).getByRole('button', { name: t('action.confirm') }).getAttribute('aria-disabled')).toBe('true');
    await waitFor(() => expect(announcements()).toContain(t('evidence.recheck_failed')));
  });

  it('unavailable evidence disables resolving actions with the reason; Remind later stays; Retry evidence enables them', async () => {
    const fake = signedIn();
    await runTask(fake);
    const body = await expand(18);
    for (const name of [t('action.confirm'), t('action.not_relevant'), t('action.dismiss')]) {
      expect(within(body).getByRole('button', { name }).getAttribute('aria-disabled')).toBe('true');
    }
    expect(within(body).getByRole('button', { name: t('action.remind_later') }).getAttribute('aria-disabled')).toBeNull();
    expect(within(body).getAllByText(t('uncertainty.evidence_unavailable')).length).toBeGreaterThan(0);
    await userEvent.click(within(body).getByRole('button', { name: t('action.retry_evidence') }));
    await waitFor(() => expect(within(body).getByRole('button', { name: t('action.confirm') }).getAttribute('aria-disabled')).toBeNull());
    expect(fake.callsTo('retryEvidence')).toContainEqual({ body: { itemRef: { type: 'impact', id: '23' }, epoch: 1 } });
  });
});
