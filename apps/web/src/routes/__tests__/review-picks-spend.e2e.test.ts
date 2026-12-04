import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { ReviewPicksDriver } from './support/live/review-picks/review-picks-driver.ts';
import { desktop, phone } from './support/layout/tap-targets.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

test.describe.configure({ mode: 'serial' });

let page: Page;
let picks: ReviewPicksDriver;

test.beforeAll(async ({ browser, baseURL }, testInfo) => {
  const missionControl = projectSettingsSchema.parse(
    testInfo.project.metadata,
  ).missionControlUrl;
  const context = await browser.newContext({ baseURL: baseURL ?? '' });
  page = await context.newPage();
  picks = new ReviewPicksDriver({ page, missionControl });
  await page.request.post(`${missionControl}/api/auth/__stub/reset`);
  await page.request.post(`${missionControl}/api/auth/__stub/sign-in`);
});

test.beforeEach(async () => {
  await page.setViewportSize(desktop);
  await page.emulateMedia({ colorScheme: 'light' });
  await picks.reset();
});

class Spend {
  static line() {
    return page.getByRole('region', { name: 'Read these lines spend' });
  }

  static async scrollsSideways(): Promise<boolean> {
    return page.evaluate(
      () =>
        document.documentElement.scrollWidth >
        document.documentElement.clientWidth,
    );
  }
}

test('counts the Read these lines budget beside the briefing and mentions lines', async () => {
  await page.goto('/settings/briefings');

  await expect(Spend.line()).toContainText(
    'Read these lines: $2.50 of $10 this month',
  );
  await expect(
    page.getByRole('region', { name: 'Mention spend' }),
  ).toBeVisible();
});

for (const colorScheme of ['light', 'dark'] as const) {
  test(`holds at 390 px wide in ${colorScheme} without scrolling sideways`, async () => {
    await page.setViewportSize(phone);
    await page.emulateMedia({ colorScheme });
    await page.goto('/settings/briefings');

    await expect(Spend.line()).toContainText('Read these lines: $2.50 of $10');
    expect(await Spend.scrollsSideways()).toBe(false);
  });
}

test('says picks are paused with the reset date once the budget is used', async () => {
  await picks.scenario('paused');
  await page.goto('/settings/briefings');

  await expect(Spend.line()).toContainText(
    'Read these lines: $9.98 of $10 this month',
  );
  await expect(Spend.line().getByRole('status')).toHaveText(
    'Picks paused: budget, resets 1 January',
  );
});

test('says Off when picks are not configured, without an error', async () => {
  await picks.scenario('not-configured');
  await page.goto('/settings/briefings');

  await expect(Spend.line()).toHaveText('Read these lines: Off');
});
