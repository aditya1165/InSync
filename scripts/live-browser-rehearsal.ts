import { randomBytes } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium, expect, type Locator, type Page } from '@playwright/test';
import { catchupViewSchema } from '#shared/dto/runs.ts';
import { createApplication, loadLiveServices } from '../server/main.ts';

const randomCode = () => randomBytes(24).toString('hex');
const accessCode = randomCode();
const adminCode = randomCode();
const screenshotDir = process.env.CAAC_REHEARSAL_SCREENSHOTS;
if (screenshotDir) await mkdir(screenshotDir, { recursive: true });
const services = loadLiveServices();
const restricted = services.source.slack.channels.find(({ name }) => name === 'product-internal');
if (!restricted || restricted.whitelisted) throw new Error('Expected the restricted demo channel to be excluded.');

const queriedChannels = new Set<string>();
const slack = services.slack;
const runtime = createApplication({
  databaseFile: ':memory:', initialMode: 'live', studyPersonaId: 'alex',
  live: { ...services, slack: {
    readHistory(channel, ...args) { queriedChannels.add(channel); return slack.readHistory(channel, ...args); },
    readThread(channel, ...args) { queriedChannels.add(channel); return slack.readThread(channel, ...args); },
    getChannel(channel) { queriedChannels.add(channel); return slack.getChannel(channel); },
  } },
  limits: (limits) => ({ ...limits, spend: { dailyCapUsd: Math.min(limits.spend.dailyCapUsd, 0.02) } }),
  http: { accessCode, adminCode, cookieSecret: randomCode(), staticDir: join(import.meta.dirname, '../dist/client') },
});

let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
try {
  const origin = await runtime.app.listen({ host: '127.0.0.1', port: 0 });
  browser = await chromium.launch();
  const browserOptions = { baseURL: origin, viewport: { width: 1440, height: 940 }, deviceScaleFactor: screenshotDir ? 2 : 1 };
  const page = await browser.newPage(browserOptions);
  const admin = await browser.newPage(browserOptions);
  const { owner, repo } = services.source.github;
  const repoUrl = `https://github.com/${owner}/${repo}`;
  async function capture(target: Locator | Page, filename: string) {
    if (screenshotDir) await target.screenshot({ path: join(screenshotDir, filename), animations: 'disabled' });
  }

  async function signIn(target: Page, path: string) {
    await target.goto(path);
    if (screenshotDir && target === page) {
      const field = target.getByLabel('Access code');
      await expect(field).toBeVisible();
      await capture(field.locator('xpath=ancestor::form'), '00-access.png');
    }
    await target.getByLabel('Access code').fill(accessCode);
    await target.keyboard.press('Enter');
  }
  async function catchUp(taskId: number, verifyEarlyProgress = false) {
    await page.getByRole('combobox', { name: 'Catch-up' }).selectOption(String(taskId), { timeout: 15_000 });
    if (verifyEarlyProgress) await expect(page.getByText('Resolving task', { exact: true }).first()).toBeVisible({ timeout: 1_000 });
    const latest = async () => catchupViewSchema.parse(await (await page.request.get(`/api/catchups/latest?taskId=${taskId}`)).json());
    await expect.poll(async () => (await latest()).status, { timeout: 45_000 }).toBe('ready');
    return (await latest()).cards.filter((card) => card.kind === 'impact');
  }
  async function expand(number: number) {
    const heading = page.getByRole('button', { name: new RegExp(`^#${number} `) });
    await heading.click();
    return page.locator('article').filter({ has: heading });
  }

  await signIn(page, '/catchup');
  const profile = await catchUp(1, true);
  expect(profile.map(({ pr }) => pr.number)).toEqual([11, 6]);
  const rename = profile[0]!;
  expect(rename.impact.classification).toBe('potentially_breaking');
  expect(rename.impact.explanation.state).toBe('ready');
  expect(rename.impact.explanation.text).toContain('The component reads user_name');
  expect(rename.impact.citations.map(({ field }) => field)).toContain('user_name');
  expect(rename.discussion.kind === 'linked' && rename.discussion.decision.status.sm).toBe('confirmed');
  const additive = profile[1]!;
  expect(additive.impact.classification).toBe('non_breaking');
  expect(additive.impact.explanation.text).toBe('The API response adds email_verified.');
  expect(additive.discussion.kind === 'linked' && additive.discussion.decision.status.aiStatus).toBe('unresolved');
  expect(additive.discussion.kind === 'linked' && additive.discussion.decision.title.includes('email_verified')).toBe(true);
  await capture(page, '01-profile-overview.png');

  const renameCard = await expand(11);
  await expect(renameCard.getByText('Potentially breaking', { exact: true }).first()).toBeVisible();
  const diffLink = renameCard.locator(`a[href="${repoUrl}/pull/11/files"]`);
  await expect(diffLink).toBeVisible({ timeout: 10_000 });
  await expect(renameCard.locator(`a[href^="${repoUrl}/blob/"]`)).toBeVisible({ timeout: 10_000 });
  await capture(renameCard, '02-profile-rename.png');
  const additiveCard = await expand(6);
  await expect(additiveCard.locator(`a[href="${repoUrl}/pull/6/files"]`)).toBeVisible({ timeout: 10_000 });
  await capture(additiveCard, '04-profile-addition.png');
  const externalRequest = page.context().waitForEvent('request', { predicate: (request) => request.url() === `${repoUrl}/pull/11/files` });
  const [popup] = await Promise.all([page.waitForEvent('popup'), diffLink.click(), externalRequest]);
  await popup.close();
  await renameCard.getByRole('link', { name: /^DEC-1/ }).click();
  const slackLink = page.getByRole('complementary').locator(`a[href^="https://${services.source.slack.workspaceDomain}/archives/"]`);
  await expect(slackLink).toBeVisible({ timeout: 10_000 });
  await capture(page.getByRole('complementary'), '03-slack-decision.png');
  await page.goto('/catchup');

  const notifications = await catchUp(2);
  expect(notifications.map(({ pr }) => pr.number)).toEqual([12]);
  expect(notifications[0]!.evidenceState).toBe('unavailable');
  const notificationCard = await expand(12);
  await expect(notificationCard.getByText('Evidence unavailable', { exact: true }).first()).toBeVisible();
  await expect(notificationCard.locator(`a[href="${repoUrl}/pull/12/files"]`).first()).toBeVisible({ timeout: 10_000 });
  await expect(notificationCard.locator(`a[href*="/archives/${restricted.id}/"]`)).toHaveCount(0);
  expect(queriedChannels.has(restricted.id)).toBe(false);
  await capture(notificationCard, '05-notifications.png');

  await signIn(admin, '/facilitator');
  await admin.getByLabel('Admin code').fill(adminCode);
  await admin.keyboard.press('Enter');
  await admin.getByRole('radio', { name: 'Fixture' }).check();
  await capture(admin.locator('main'), '06-facilitator.png');
  await admin.getByRole('button', { name: 'Reset to baseline' }).click();
  await expect.poll(() => runtime.queries.getSettings().mode).toBe('fixture');
  await page.reload();
  await expect(page.getByText(/This session was reset by the facilitator/)).toBeVisible();
  await capture(page, '07-participant-reset.png');
  await page.getByRole('button', { name: 'Continue' }).click();
  const offline = await catchUp(1);
  expect(offline.map(({ pr }) => pr.number).sort((a, b) => a - b)).toEqual([5, 6]);
  console.log('Profile, Notifications, evidence destinations, and facilitator reset passed in Chromium.');
} finally {
  await browser?.close();
  await runtime.app.close();
}
