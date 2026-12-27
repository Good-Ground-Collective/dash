import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { otherPull } from './support/live/review-picks/review-picks-stub.ts';
import {
  ReviewPicksDriver,
  reviewRequest,
} from './support/live/review-picks/review-picks-driver.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

test.describe.configure({ mode: 'serial' });

let page: Page;
let missionControl: string;
let picks: ReviewPicksDriver;

const otherPullRequest = otherPull;
const firstPicks = 'Changes how the cart total is rounded.';
const otherPicks = 'Counts stock per warehouse instead of per shelf.';

test.beforeAll(async ({ browser, baseURL }, testInfo) => {
  missionControl = projectSettingsSchema.parse(
    testInfo.project.metadata,
  ).missionControlUrl;
  const context = await browser.newContext({ baseURL: baseURL ?? '' });
  page = await context.newPage();
  picks = new ReviewPicksDriver({ page, missionControl });
  await page.request.post(`${missionControl}/api/auth/__stub/reset`);
  await page.request.post(`${missionControl}/api/auth/__stub/sign-in`);
  await page.request.post(
    `${missionControl}/integrations/github/__stub/feed?name=populated`,
  );
  await page.request.post(
    `${missionControl}/integrations/github/__stub/pull-details?name=normal`,
  );
});

test.beforeEach(async () => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await picks.reset();
});

test('a ready event while idle refreshes the picks and leaves focus where it was', async () => {
  await picks.open();
  const back = page.getByRole('link', { name: /Review requests/u });
  await back.focus();
  await expect(back).toBeFocused();

  await picks.finish({ name: 'stale' });

  await expect(picks.panel()).toContainText('The PR has new commits since');
  await expect(back).toBeFocused();
  await expect(picks.reEvaluate()).not.toBeFocused();
});

test('Re-evaluate started on one pull request does not carry over to the next one opened in the app', async () => {
  await picks.open();
  await picks.reEvaluate().click();
  await expect(picks.panel().locator('[aria-busy="true"]')).toHaveCount(1);

  await picks.goToPullInApp(otherPullRequest);

  await expect(picks.panel().locator('[aria-busy="true"]')).toHaveCount(0);
  await expect(picks.reEvaluate()).toHaveText('Re-evaluate');
  await expect(picks.reEvaluate()).toBeEnabled();
  await expect(picks.panel()).toContainText(otherPicks);
  await expect(picks.panel()).not.toContainText(firstPicks);
});

test('a ready event for the first pull request after leaving it does not put its lines on the next one', async () => {
  await picks.open();
  await expect(picks.panel()).toContainText(firstPicks);
  await picks.reEvaluate().click();
  await picks.goToPullInApp(otherPullRequest);
  await expect(picks.panel()).toContainText(otherPicks);

  await picks.finish({ id: reviewRequest, name: 'fresh' });

  await expect(picks.panel()).toContainText(otherPicks);
  await expect(picks.panel()).not.toContainText(firstPicks);
  await expect(picks.panel().locator('[aria-busy="true"]')).toHaveCount(0);
});

test('a refusal shown on one pull request does not carry over to the next one opened in the app', async () => {
  await picks.refuse('rate-limited');
  await picks.open();
  await picks.reEvaluate().click();
  await expect(picks.panel().getByRole('alert')).toBeVisible();

  await picks.goToPullInApp(otherPullRequest);

  await expect(picks.panel().getByRole('alert')).toHaveCount(0);
  await expect(picks.reEvaluate()).toBeEnabled();
});

test('a page reload still in flight when the run finishes does not put the earlier picks back', async () => {
  const reload = await picks.holdReload();
  await picks.open();
  await reload.read;
  await picks.finish({ name: 'stale' });
  await expect(picks.panel()).toContainText('The PR has new commits since');

  const readAgain = await reload.deliver();

  await expect(picks.panel()).toContainText('The PR has new commits since');
  expect(
    readAgain,
    'got no read of the picks after the reload landed, wanted one',
  ).toBe(true);
});
