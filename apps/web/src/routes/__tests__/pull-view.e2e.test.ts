import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { phone, TapTargets } from './support/layout/tap-targets.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

test.describe.configure({ mode: 'serial' });

let page: Page;
let missionControl = '';

/** The pull request page for a pull request of the stubbed feed. */
class PullPage {
  static async scenario(name: string): Promise<void> {
    await page.request.post(
      `${missionControl}/integrations/github/__stub/feed?name=${name}`,
    );
  }

  static async open(id: string): Promise<void> {
    await page.goto(`/github/pulls/${encodeURIComponent(id)}`);
  }

  static async overflow(): Promise<number> {
    return page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );
  }
}

const reviewRequest = 'acme-labs/api/pull/405';
const myPullRequest = 'acme-labs/web/pull/90';

test.beforeAll(async ({ browser, baseURL }, testInfo) => {
  missionControl = projectSettingsSchema.parse(
    testInfo.project.metadata,
  ).missionControlUrl;
  const context = await browser.newContext({ baseURL: baseURL ?? '' });
  page = await context.newPage();
  await page.request.post(`${missionControl}/api/auth/__stub/reset`);
  await page.request.post(`${missionControl}/api/auth/__stub/sign-in`);
});

test.beforeEach(async () => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await PullPage.scenario('populated');
});

test('a review request shows its title, chips, group, checks and reviewers', async () => {
  await PullPage.open(reviewRequest);

  await expect(page).toHaveTitle('Drop the legacy export job · GitHub · Dash');
  await expect(
    page.getByRole('heading', { level: 1, name: 'Drop the legacy export job' }),
  ).toBeVisible();
  await expect(page.getByText('acme-labs/api #405')).toBeVisible();
  await expect(page.getByText('by grace')).toBeVisible();
  await expect(page.getByText(/opened/u)).toBeVisible();
  await expect(
    page.getByRole('link', { name: 'GitHub', exact: true }),
  ).toHaveAttribute('aria-current', 'page');

  const chips = page.getByRole('list', { name: 'Status' });
  await expect(chips).toContainText('1 check failing');
  await expect(chips).toContainText('Bot review outdated');
  await expect(chips).toContainText('L · 9 files');
  await expect(page.getByText('Needs a human')).toBeVisible();
  await expect(
    page.getByText('· Checks failing', { exact: true }),
  ).toBeVisible();

  const checks = page.getByRole('region', { name: 'Checks', exact: true });
  await expect(checks).toContainText('Passing');
  await expect(
    page.getByRole('region', { name: 'Requested reviewers' }),
  ).toContainText('ada');
  await expect(
    page.getByRole('link', { name: '← Review requests' }),
  ).toHaveAttribute('href', '/github?tab=review');
});

test('Open in GitHub opens the pull request in a new tab', async () => {
  await PullPage.open(reviewRequest);

  const link = page.getByRole('link', {
    name: 'Open in GitHub (opens GitHub)',
  });
  await expect(link).toHaveAttribute(
    'href',
    'https://github.com/acme-labs/api/pull/405',
  );
  await expect(link).toHaveAttribute('target', '_blank');
  const checks = page.getByRole('link', {
    name: 'Checks on GitHub (opens GitHub)',
  });
  await expect(checks).toHaveAttribute(
    'href',
    'https://github.com/acme-labs/api/pull/405/checks',
  );
});

test('the failing-checks button opens the shared check modal, and focus returns to it', async () => {
  await PullPage.open(myPullRequest);

  const button = page.getByRole('button', { name: 'Show failing checks' });
  await button.click();

  const modal = page.getByRole('dialog', { name: 'build' });
  await expect(modal).toContainText('1 of 2');
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(button).toBeFocused();
});

test('an id that is not in the feed answers 404', async () => {
  const response = await page.goto('/github/pulls/PR_nobody');

  expect(response?.status()).toBe(404);
});

test('a feed that did not load shows a notice, not a failed page', async () => {
  await PullPage.scenario('failing');

  const response = await page.goto(
    `/github/pulls/${encodeURIComponent(reviewRequest)}`,
  );

  expect(response?.status()).toBe(200);
  await expect(page.getByRole('status')).toContainText(
    'This pull request didn’t load',
  );
  await expect(page).toHaveTitle('Pull request · GitHub · Dash');
});

test('at 390 px nothing scrolls sideways and the controls are comfortable to tap', async () => {
  await page.setViewportSize(phone);
  await PullPage.open(myPullRequest);

  expect(await PullPage.overflow()).toBeLessThanOrEqual(0);
  await TapTargets.expectTallEnough(
    page.getByRole('link', { name: '← Review requests' }),
  );
  await TapTargets.expectTallEnough(
    page.getByRole('link', { name: /^Open in GitHub/u }),
  );
  await TapTargets.expectTallEnough(
    page.getByRole('button', { name: 'Show failing checks' }),
  );
  await TapTargets.expectTallEnough(
    page.getByRole('link', { name: /^Checks on GitHub/u }),
  );

  await page.getByRole('button', { name: 'Show failing checks' }).click();
  const modal = page.getByRole('dialog', { name: 'build' });
  const box = await modal.boundingBox();
  expect(box?.width ?? 0).toBeGreaterThanOrEqual(phone.width - 1);
  await page.keyboard.press('Escape');
});
