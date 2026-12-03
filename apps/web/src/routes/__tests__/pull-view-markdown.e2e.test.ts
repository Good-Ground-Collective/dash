import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { phone, TapTargets } from './support/layout/tap-targets.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

test.describe.configure({ mode: 'serial' });

let page: Page;

const reviewRequest = 'acme-labs/api/pull/405';

class ConversationPage {
  static entry(index: number) {
    return page
      .getByRole('region', { name: 'Conversation' })
      .locator('li.entry')
      .nth(index);
  }

  static async open(): Promise<void> {
    await page.goto(`/github/pulls/${encodeURIComponent(reviewRequest)}`);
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

test('hostile markup in a body is stripped and a link out opens GitHub safely', async () => {
  await ConversationPage.open();

  const first = ConversationPage.entry(0);
  await expect(first.locator('.rendered script, .rendered iframe')).toHaveCount(
    0,
  );
  await expect(first.locator('.rendered [onerror]')).toHaveCount(0);
  expect(await page.evaluate(() => Reflect.has(window, '__injected'))).toBe(
    false,
  );
  const issue = first.getByRole('link', { name: '#101' });
  await expect(issue).toHaveAttribute('target', '_blank');
  await expect(issue).toHaveAttribute('rel', 'noreferrer noopener');
  await expect(first.getByText('unsafe')).toBeVisible();
  await expect(first.getByRole('link', { name: 'unsafe' })).toHaveCount(0);
});

test('a bot summary shows its table, alert and task list, hides its marker, and collapses behind Show all', async () => {
  await ConversationPage.open();

  const summary = ConversationPage.entry(1);
  await expect(summary).not.toContainText('review-bot:state');
  await expect(summary.locator('.markdown-alert')).toContainText(
    'Two notes on the removed job.',
  );
  await expect(summary.locator('table th')).toHaveCount(3);
  await expect(summary.locator('input[type="checkbox"]')).toHaveCount(2);
  await expect(
    summary.locator('input[type="checkbox"]').first(),
  ).toBeDisabled();

  const toggle = summary.getByRole('button', { name: /^Show all/u });
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(
    summary.getByText('Last line of the summary.'),
  ).not.toBeInViewport();
  const collapsed = (await summary.boundingBox())?.height ?? 0;

  await toggle.click();

  await expect(
    summary.getByRole('button', { name: /^Show less/u }),
  ).toHaveAttribute('aria-expanded', 'true');
  expect((await summary.boundingBox())?.height ?? 0).toBeGreaterThan(collapsed);
  await expect(summary.getByText('Last line of the summary.')).toBeVisible();
});

test('a short body has no Show all control', async () => {
  await ConversationPage.open();

  const second = ConversationPage.entry(2);
  await expect(second.getByRole('button')).toHaveCount(0);
});

test('at 390 px a rendered table scrolls inside its own box and Show all is a tap target', async () => {
  await page.setViewportSize(phone);
  await ConversationPage.open();

  const summary = ConversationPage.entry(1);
  await TapTargets.expectTallEnough(
    summary.getByRole('button', { name: /^Show all/u }),
  );
  await summary.getByRole('button', { name: /^Show all/u }).click();
  const table = summary.locator('table');
  expect(
    await table.evaluate((node) => node.scrollWidth > node.clientWidth),
  ).toBe(true);
  const row = table.locator('tbody tr').first();
  const lineHeight = await row
    .locator('td')
    .first()
    .evaluate((cell) => Number.parseFloat(getComputedStyle(cell).lineHeight));
  expect((await row.boundingBox())?.height ?? 0).toBeLessThan(lineHeight * 2);
  expect(await ConversationPage.overflow()).toBeLessThanOrEqual(0);
});

test('Show all follows the body as the width changes', async () => {
  await ConversationPage.open();

  const wrapped = ConversationPage.entry(4);
  const toggle = wrapped.getByRole('button', { name: /^Show all/u });
  await expect(wrapped.getByText('note0')).toBeVisible();
  await expect(toggle).toHaveCount(0);

  await page.setViewportSize(phone);
  await expect(toggle).toBeVisible();

  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(toggle).toHaveCount(0);

  await page.setViewportSize(phone);
  await expect(toggle).toBeVisible();
});
