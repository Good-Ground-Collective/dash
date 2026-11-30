import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { BriefingDriver } from './support/live/briefings/briefing-driver.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

test.describe.configure({ mode: 'serial' });

let page: Page;
let missionControl = '';
let briefing: BriefingDriver;

/** The usage figures a person sees on the Agents page, and the stub's control over what Mission Control says. */
class Usage {
  static session(suffix: string): ReturnType<Page['locator']> {
    return page.locator(`li.session[data-session-key$="${suffix}"]`);
  }

  static async open(): Promise<void> {
    await page.request.post(
      `${missionControl}/api/agents/__stub/scenario?name=several`,
    );
    await page.goto('/agents');
    await briefing.listening();
  }

  static async send(name: string): Promise<void> {
    await page.request.post(
      `${missionControl}/api/agents/__stub/usage?name=${name}`,
    );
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
  missionControl = projectSettingsSchema.parse(
    testInfo.project.metadata,
  ).missionControlUrl;
  const context = await browser.newContext({ baseURL: baseURL ?? '' });
  page = await context.newPage();
  briefing = new BriefingDriver({ page, missionControl });
  await page.request.post(`${missionControl}/api/auth/__stub/reset`);
  await page.request.post(`${missionControl}/api/auth/__stub/sign-in`);
});

test('a session shows its tokens and cost when it has usage, and nothing when it has none', async () => {
  await Usage.open();

  await expect(Usage.session('session-outbox-1').locator('.usage')).toHaveText(
    '1.2k in · 340 out · 5.1k cache · $0.42',
  );
  await expect(Usage.session('session-cloud-live')).not.toContainText('cache');
  await expect(page.locator('li.session .usage')).toHaveCount(1);
});

test('a live usage event updates the figures without a reload', async () => {
  await page.evaluate(() => {
    Object.assign(window, { stayedOnThisPage: true });
  });

  await Usage.send('usage-first');
  await expect(
    Usage.session('session-cloud-live').locator('.usage'),
  ).toHaveText('950 in · 80 out · 0 cache · <$0.01');

  await Usage.send('usage-more');
  await expect(Usage.session('session-outbox-1').locator('.usage')).toHaveText(
    '2.5M in · 12.4k out · 7.6k cache · $7.50',
  );
  await expect(page.locator('li.session .usage')).toHaveCount(2);
  expect(await page.evaluate(() => 'stayedOnThisPage' in window)).toBe(true);
});

test('usage reads back after a reload', async () => {
  await page.reload();
  await briefing.listening();

  await expect(page.locator('li.session .usage')).toHaveCount(2);
});

test('a phone shows usage without sideways scrolling', async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await briefing.listening();

  await expect(page.locator('li.session .usage')).toHaveCount(2);
  expect(await Usage.overflow()).toBeLessThanOrEqual(0);
  const usage = await Usage.session('session-outbox-1')
    .locator('.usage')
    .boundingBox();
  expect((usage?.x ?? -1) + (usage?.width ?? 999)).toBeLessThanOrEqual(390);
  await page.setViewportSize({ width: 1280, height: 800 });
});
