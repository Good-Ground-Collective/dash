import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { phone, TapTargets } from './support/layout/tap-targets.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

test.describe.configure({ mode: 'serial' });

let page: Page;

const reviewRequest = 'acme-labs/api/pull/405';
const myPullRequest = 'acme-labs/web/pull/90';

class PullPage {
  static async open(id: string): Promise<void> {
    await page.goto(`/github/pulls/${encodeURIComponent(id)}`);
  }

  static panel() {
    return page.getByRole('region', { name: 'Linked ticket' });
  }

  static async overflow(): Promise<number> {
    return page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );
  }
}

test.beforeAll(async ({ browser, baseURL }, testInfo) => {
  const missionControl = projectSettingsSchema.parse(
    testInfo.project.metadata,
  ).missionControlUrl;
  const context = await browser.newContext({ baseURL: baseURL ?? '' });
  page = await context.newPage();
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
});

test('tickets the connection has rules for are linked after the closing issues, labelled with their host, and open in a new tab', async () => {
  await PullPage.open(reviewRequest);

  const items = PullPage.panel().locator('li.ticket');
  await expect(items).toHaveCount(4);
  await expect(items.nth(0)).toHaveAttribute(
    'data-ticket',
    'acme-labs/api#101',
  );
  const link = PullPage.panel().getByRole('link', {
    name: /ABC-7 · example\.atlassian\.net/u,
  });
  await expect(link).toHaveAttribute(
    'href',
    'https://example.atlassian.net/browse/ABC-7',
  );
  await expect(link).toHaveAttribute('target', '_blank');
  await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  await expect(items.nth(2)).toHaveAttribute('data-mentioned', 'ABC-7');
});

test('a pull request with no ticket link rules points to the Ticket links setting', async () => {
  await PullPage.open(myPullRequest);

  const panel = PullPage.panel();
  await expect(panel).toContainText('No linked ticket.');
  const settings = panel.getByRole('link', { name: 'Add ticket links' });
  await expect(settings).toHaveAttribute('href', '/settings/ticket-links');
  await TapTargets.expectTallEnough(settings);
});

test('at 390 px long keys and hosts wrap without scrolling sideways and each link is comfortable to tap', async () => {
  await page.setViewportSize(phone);
  await PullPage.open(reviewRequest);

  const mentioned = PullPage.panel().locator('[data-mentioned]');
  await expect(mentioned).toHaveCount(2);
  expect(await PullPage.overflow()).toBeLessThanOrEqual(0);
  for (const link of await mentioned.getByRole('link').all()) {
    await TapTargets.expectTallEnough(link);
  }

  await PullPage.open(myPullRequest);
  expect(await PullPage.overflow()).toBeLessThanOrEqual(0);
  await TapTargets.expectTallEnough(
    PullPage.panel().getByRole('link', { name: 'Add ticket links' }),
  );
});
