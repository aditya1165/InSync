import { expect, test, type Page } from '@playwright/test';
import { createRequire } from 'node:module';
import { linksResponseSchema } from '../shared/dto/links.ts';
import { reviewQueueResponseSchema } from '../shared/dto/queue.ts';

const axePath = createRequire(import.meta.url).resolve('axe-core/axe.min.js');
const accessCode = 'browser-fixture-access';
const adminCode = 'browser-fixture-facilitator';

async function signIn(page: Page) {
  await page.goto('/catchup');
  await page.getByLabel('Access code').fill(accessCode);
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: /^Alex ·/ }).click();
}

async function checkAxe(page: Page) {
  await page.addScriptTag({ path: axePath });
  const violations = await page.evaluate(async () => {
    const { axe } = globalThis as unknown as { axe: { run(options: unknown): Promise<{ violations: Array<{ id: string; nodes: Array<{ target: string[] }> }> }> } };
    const audit = await axe.run({ runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } });
    return audit.violations.map(({ id, nodes }) => ({ id, nodes: nodes.map(({ target }) => target) }));
  });
  expect(violations).toEqual([]);
}

test('keyboard catch-up shows real evidence, saves a review, and survives reload', async ({ page }) => {
  await signIn(page);
  const task = page.getByRole('combobox', { name: 'Catch-up' });
  await expect(task.locator('option:checked')).toHaveText('Select a task');
  await expect(task.getByRole('option', { name: '#1 Build profile settings component', exact: true })).toBeAttached();
  await expect(task).toBeFocused();
  await task.press('ArrowDown');
  await expect(task).toHaveValue('1');
  const first = page.getByRole('button', { name: /^#5 / });
  await expect(first).toBeVisible();
  await first.focus();
  await page.keyboard.press('Enter');
  await expect(first).toHaveCSS('outline-width', '2px');
  const card = page.locator('article').filter({ has: first });
  await expect(card.getByText('Potentially breaking', { exact: true }).first()).toBeVisible();
  await expect(card.getByText(/ProfileSettings/).first()).toBeVisible();
  await card.getByRole('button', { name: 'Confirm', exact: true }).press('Enter');
  await expect(card.getByRole('status')).toContainText('Confirmed by you');
  const live = page.locator('[data-live-region]');
  await expect(live).toContainText('Reading sources: done');
  await expect(live).toContainText(/new card/i);
  await expect(live).toContainText('Catch-up finished');

  await page.reload();
  await expect(first).toBeVisible();
  await first.press('Enter');
  await expect(card.getByRole('button', { name: 'Undo', exact: true })).toBeVisible();

  await checkAxe(page);
});

test('shared decision detail and review queue use the same fixture data', async ({ page }) => {
  await signIn(page);
  await page.getByRole('link', { name: 'Decisions & links' }).click();
  await page.getByRole('button', { name: 'Scan discussions' }).click();
  await page.getByRole('button', { name: /replace `?user_name|display_name/i }).first().click();
  const details = page.getByRole('complementary');
  await expect(details.getByText(/Confirmed by Priya/).first()).toBeVisible();
  await expect(details.getByText(/Ship the contract and the serializer change together/)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(details).toHaveCount(0);
  const decision = page.getByRole('button', { name: /^DEC-1/ });
  await expect(decision).toBeFocused();
  await expect(page.getByRole('button', { name: /^DEC-2/ })).toBeVisible();
  await decision.press('ArrowDown');
  await expect(page.getByRole('button', { name: /^DEC-2/ })).toBeFocused();

  await page.getByRole('link', { name: 'Review queue' }).click();
  await expect(page.getByRole('tab', { name: /Needs review/ })).toBeVisible();
  await page.getByRole('tab', { name: /Needs review/ }).press('ArrowRight');
  await expect(page.getByRole('tab', { name: /Remind later/ })).toBeFocused();
  await expect(page.getByRole('tab', { name: /Remind later/ })).toHaveAttribute('aria-selected', 'true');
});

test('real Chromium accessibility audit covers the entry, persona picker and remaining screens', async ({ page }) => {
  await page.goto('/catchup');
  await expect(page.getByRole('heading', { name: 'Access code' })).toBeVisible();
  await checkAxe(page);
  await page.getByLabel('Access code').fill(accessCode);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: /^Alex ·/ })).toBeVisible();
  await checkAxe(page);
  await page.getByRole('button', { name: /^Alex ·/ }).click();
  for (const [path, heading] of [['/decisions', 'Decisions & links'], ['/review-queue', 'Review queue'], ['/dependencies', 'Dependencies']]) {
    await page.goto(path!);
    await expect(page.getByRole('heading', { name: heading!, exact: true })).toBeVisible();
    if (path === '/review-queue') await expect(page.getByRole('tab', { name: /Needs review/ })).toBeVisible();
    await checkAxe(page);
  }
  await page.goto('/facilitator');
  await expect(page.getByRole('heading', { name: 'Admin code' })).toBeVisible();
  await checkAxe(page);
  await page.locator('input[type=password]').fill(adminCode);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Reset to baseline' })).toBeVisible();
  await checkAxe(page);
});

test('facilitator reset locks the study persona and clears an open participant session', async ({ page, browser }) => {
  await signIn(page);
  const facilitator = await browser.newContext({ baseURL: 'http://127.0.0.1:4173', extraHTTPHeaders: { origin: 'http://127.0.0.1:4173' } });
  try {
    const { request } = facilitator;
    expect((await request.post('/api/session', { data: { accessCode } })).ok()).toBe(true);
    expect((await request.post('/api/admin/session', { data: { adminCode } })).ok()).toBe(true);
    for (const variant of ['5a', '5b', 'none']) {
      const result = await request.post('/api/admin/reset', { data: { mode: 'fixture', variant, studyPersonaId: 'alex' } });
      expect(result.ok()).toBe(true);
      expect(await result.json()).toMatchObject({ variant, studyPersonaId: 'alex' });
    }
    await page.reload();
    await expect(page.getByText(/This session was reset by the facilitator/)).toBeVisible();
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(page.getByRole('heading', { level: 1, name: /See what may affect/ })).toBeVisible();
  } finally {
    await facilitator.close();
  }
});

const origin = 'http://127.0.0.1:4173';

async function post(page: Page, path: string, data: unknown) {
  const response = await page.request.post(path, { data: JSON.stringify(data), headers: { origin, 'content-type': 'application/json' } });
  expect(response.ok(), path).toBe(true);
  return response;
}

async function fixtureControl(page: Page, action: string) {
  const response = await page.request.post('/__fixture-test', {
    data: JSON.stringify(action),
    headers: { 'content-type': 'application/json', 'x-caac-playwright': 'fixture-scenario' },
  });
  expect(response.ok()).toBe(true);
}

async function freshFixture(page: Page) {
  await post(page, '/api/session', { accessCode });
  await post(page, '/api/admin/session', { adminCode });
  await post(page, '/api/admin/reset', { mode: 'fixture', variant: 'none', studyPersonaId: null });
  await page.context().clearCookies();
  await signIn(page);
}

async function run(page: Page, path: string, input: unknown) {
  const { runId } = await (await post(page, path, input)).json();
  await expect.poll(async () => (await (await page.request.get('/api/runs/' + runId)).json()).status).toMatch(/^(ready|partial)$/);
}

test('T1 shows ordered link warnings on the changed decision and shows the deleted thread notice', async ({ page }) => {
  await freshFixture(page);
  await run(page, '/api/catchups', { taskId: 1 });
  await page.goto('/decisions?d=DEC-1');
  const link = page.locator('.link-row').filter({ has: page.getByRole('heading', { name: /^#5 / }) });
  await link.getByRole('button', { name: 'Reject', exact: true }).click();
  await expect(link.getByRole('button', { name: 'Undo', exact: true })).toBeVisible();
  await fixtureControl(page, 'material_push');
  await run(page, '/api/scans', {});
  await run(page, '/api/catchups', { taskId: 1 });
  await page.reload();
  const earlier = 'Rejected for the earlier reading';
  const decisionChanged = 'Decision changed since this link was decided';
  const prChanged = 'PR changed since this link was rejected';
  const chips = link.locator('ul.chip-stack li');
  await expect(chips).toHaveText([earlier, decisionChanged, prChanged]);
  const tops = await chips.evaluateAll((elements) => elements.map((item) => item.getBoundingClientRect().top));
  expect(tops).toEqual([...tops].sort((a, b) => a - b));
  await expect(page.getByRole('row').filter({ has: page.getByRole('button', { name: /^DEC-1/ }) }).getByText('Changed since confirmed', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Set status for the new reading', exact: true })).toBeVisible();

  await page.goto('/catchup?task=1');
  const impacted = page.getByRole('button', { name: /^#5 / });
  await impacted.click();
  const card = page.locator('article').filter({ has: impacted });
  await expect(card.getByText('Changed since confirmed', { exact: true })).toBeVisible();
  await expect(card.getByText(decisionChanged, { exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Review queue' }).click();
  const queue = reviewQueueResponseSchema.parse(await (await page.request.get('/api/review-queue')).json());
  const matchingRow = queue.items.findIndex((row) => row.type === 'link' && row.item.pr.number === 5 && row.item.decision.id === 'DEC-1');
  expect(matchingRow).toBeGreaterThanOrEqual(0);
  await page.locator('[data-list-item]').nth(matchingRow).click();
  await expect(page.getByRole('complementary').locator('ul.chip-stack li')).toHaveText([earlier, decisionChanged, prChanged]);

  await fixtureControl(page, 'delete_thread');
  const { epoch } = await (await page.request.get('/api/me')).json();
  await post(page, '/api/evidence/retry', { itemRef: { type: 'decision', id: 'DEC-1' }, epoch });
  await page.goto('/decisions?d=DEC-1');
  await expect(page.getByText(/This Slack thread was deleted/)).toBeVisible();
});

async function linkActions(page: Page) {
  const { links } = linksResponseSchema.parse(await (await page.request.get('/api/links')).json());
  const link = links.find((item) => item.decision.id === 'DEC-1' && item.pr.number === 5)!;
  return link.allowedActions.filter(({ action }) => action === 'confirm_link' || action === 'reject_link');
}

test('T2 announces unavailable evidence and focuses the save refusal after a stale link binding', async ({ page }) => {
  await freshFixture(page);
  await run(page, '/api/catchups', { taskId: 1 });
  await fixtureControl(page, 'expire');
  await fixtureControl(page, 'hold_thread');
  await page.goto('/decisions?d=DEC-1');
  try {
    await expect(page.getByText('Checking evidence…', { exact: true }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Confirm link', exact: true }).first()).toHaveAttribute('aria-disabled', 'true');
    expect(await linkActions(page)).toEqual(expect.arrayContaining([
      expect.objectContaining({ action: 'confirm_link', enabled: false }),
      expect.objectContaining({ action: 'reject_link', enabled: false }),
    ]));
  } finally {
    await fixtureControl(page, 'release_thread');
  }
  const link = page.locator('.link-row').filter({ has: page.getByRole('heading', { name: /^#5 / }) });
  const confirm = link.getByRole('button', { name: 'Confirm link', exact: true });
  const reject = link.getByRole('button', { name: 'Reject', exact: true });
  await expect(confirm).not.toHaveAttribute('aria-disabled', 'true');
  await expect(reject).not.toHaveAttribute('aria-disabled', 'true');
  expect(await linkActions(page)).toEqual(expect.arrayContaining([
    expect.objectContaining({ action: 'confirm_link', enabled: true }),
    expect.objectContaining({ action: 'reject_link', enabled: true }),
  ]));

  await fixtureControl(page, 'edit_thread');
  const { epoch } = await (await page.request.get('/api/me')).json();
  await post(page, '/api/evidence/retry', { itemRef: { type: 'decision', id: 'DEC-1' }, epoch });
  await confirm.click();
  const refusal = link.getByText(/This decision, its Slack thread or this PR changed while you were reading/);
  await expect(refusal).toBeVisible();
  await expect(link.locator(':focus')).toContainText(/Your choice wasn't saved/);

  await fixtureControl(page, 'expire');
  await fixtureControl(page, 'fail_thread');
  await page.reload();
  await expect(confirm).toHaveAttribute('aria-disabled', 'true');
  await expect(page.getByText('Evidence unavailable: retry first', { exact: true }).first()).toBeVisible();
  await expect(confirm).toHaveAccessibleDescription(/Evidence unavailable: retry first/);
  await confirm.focus();
  await expect(confirm).toBeFocused();
  await expect(reject).toHaveAttribute('aria-disabled', 'true');
  expect(await linkActions(page)).toEqual(expect.arrayContaining([
    expect.objectContaining({ action: 'confirm_link', enabled: false }),
    expect.objectContaining({ action: 'reject_link', enabled: false }),
  ]));
  await expect(page.locator('[data-live-region]')).toContainText(/couldn.t check the evidence/i);
  await fixtureControl(page, 'release_thread');
});

test('Catch-up and Review queue use the fixture state and offer the next action', async ({ page }) => {
  await freshFixture(page);
  await expect(page.getByText(/Pick one of your tasks/)).toBeVisible();
  await page.getByRole('link', { name: 'Review queue' }).click();
  await expect(page.getByText('Nothing needs review.', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'My work' }).click();
  await page.getByRole('group', { name: 'My tasks' }).getByRole('button', { name: /^GitHub · #1 / }).click();
  await page.getByRole('button', { name: 'Catch me up' }).click();
  for (const number of [5, 6]) {
    // My work dashboard: pick the change from the list, then review it in the detail panel.
    await page.getByRole('list', { name: 'Proposed changes' }).getByRole('button', { name: new RegExp(`^PR #${number} `) }).click();
    const card = page.locator('article.change-detail');
    await expect(card.getByRole('heading', { level: 3 })).toBeVisible();
    await card.getByRole('button', { name: 'Confirm', exact: true }).click();
    await expect(card.getByRole('status')).toContainText('Confirmed by you');
  }
  await expect(page.getByRole('heading', { name: /You're caught up on/ })).toBeVisible();
});

test('T4 announces a Partial catch-up result and offers one Refresh', async ({ page }) => {
  await freshFixture(page);
  await fixtureControl(page, 'partial_github');
  await page.getByRole('combobox', { name: 'Catch-up' }).press('ArrowDown');
  await expect(page.locator('[data-live-region]')).toContainText("GitHub couldn't be reached. Slack results are shown.");
  await expect(page.getByRole('button', { name: 'Refresh', exact: true })).toHaveCount(1);
  await expect(page.getByRole('main')).toBeVisible();
  await expect(page.getByRole('navigation')).toBeVisible();
});

/** Count the nodes under `inner` whose right edge passes the right edge of the nearest `outer` container. */
async function countOutside(page: Page, outer: string, inner: string): Promise<number> {
  let outside = 0;
  for (const container of await page.locator(outer).all()) {
    const box = await container.boundingBox();
    for (const node of await container.locator(inner).all()) {
      const nodeBox = await node.boundingBox();
      if (box && nodeBox && nodeBox.x + nodeBox.width > box.x + box.width + 0.5) outside += 1;
    }
  }
  return outside;
}

test('layout at 1440 px: decision chips stay in their columns and mapping paths stay in the panel', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await signIn(page);
  await page.getByRole('link', { name: 'Decisions & links' }).click();
  await page.getByRole('button', { name: 'Scan discussions' }).click();
  await page.getByRole('button', { name: /^DEC-1/ }).click();
  await expect(page.getByRole('complementary')).toBeVisible();
  expect(await countOutside(page, '.decisions-table td', '.chip')).toBe(0);

  await page.getByRole('link', { name: 'Dependencies' }).click();
  await page.getByRole('button', { name: /NotificationPreferences/ }).click();
  await expect(page.getByText('frontend/src/components/NotificationPreferences.tsx')).toBeVisible();
  expect(await countOutside(page, '.list-detail__detail', '.details code')).toBe(0);
});
