import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

const touchTarget = 44;

test.describe.configure({ mode: 'serial' });

let page: Page;
let missionControl = '';

/** Where the person dismisses a request: the popover from the bubble, and Home's card. */
class Surfaces {
  static popover(): ReturnType<Page['getByRole']> {
    return page.getByRole('dialog', { name: 'Needs you' });
  }

  static card(): ReturnType<Page['getByRole']> {
    return page.getByRole('region', { name: 'Needs you', exact: true });
  }

  static async scenario(name: string): Promise<void> {
    await page.request.post(
      `${missionControl}/api/needs-you/__stub/scenario?name=${name}`,
    );
  }

  static async openPopover(): Promise<void> {
    await page
      .getByRole('button', { name: /^Needs you, \d+ waiting$/u })
      .click();
    await expect(Surfaces.popover()).toBeVisible();
  }

  static count(count: number): ReturnType<Page['getByRole']> {
    return page.getByRole('button', { name: `Needs you, ${count} waiting` });
  }

  static async scrollsSideways(): Promise<boolean> {
    return page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
  }
}

test.beforeAll(async ({ browser, baseURL }, testInfo) => {
  missionControl = projectSettingsSchema.parse(
    testInfo.project.metadata,
  ).missionControlUrl;
  const context = await browser.newContext({ baseURL: baseURL ?? '' });
  page = await context.newPage();
  await page.request.post(`${missionControl}/api/auth/__stub/reset`);
  await page.request.post(`${missionControl}/api/auth/__stub/sign-in`);
});

test('dismissing a request in the popover removes it, lowers the count and keeps it gone after a reload', async () => {
  await Surfaces.scenario('several');
  await page.goto('/');
  await expect(Surfaces.count(4)).toBeVisible();
  await Surfaces.openPopover();
  const rows = Surfaces.popover().locator('li.item');
  await expect(rows).toHaveCount(4);
  const dismissed = await rows.first().locator('.headline').innerText();

  await rows.first().getByRole('button', { name: 'Dismiss' }).click();

  await expect(rows).toHaveCount(3);
  await expect(Surfaces.popover()).not.toContainText(dismissed);
  await page.keyboard.press('Escape');
  await expect(Surfaces.count(3)).toBeVisible();

  await page.reload();
  await expect(Surfaces.count(3)).toBeVisible();
  await Surfaces.openPopover();
  await expect(Surfaces.popover()).not.toContainText(dismissed);
  await page.keyboard.press('Escape');
});

test('Home’s card has Dismiss on each request too', async () => {
  await Surfaces.scenario('several');
  await page.goto('/');

  const rows = Surfaces.card().locator('li.item');
  await expect(rows).toHaveCount(4);
  await expect(
    Surfaces.card().getByRole('button', { name: 'Dismiss' }),
  ).toHaveCount(4);

  await rows.first().getByRole('button', { name: 'Dismiss' }).click();

  await expect(rows).toHaveCount(3);
  await expect(Surfaces.count(3)).toBeVisible();
});

test('Dismiss is a 44 px target and nothing scrolls sideways at 390 px', async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  await Surfaces.scenario('several');
  await page.goto('/');

  const button = Surfaces.card()
    .getByRole('button', { name: 'Dismiss' })
    .first();
  await expect(button).toBeVisible();
  const box = await button.boundingBox();
  expect(box?.height).toBeGreaterThanOrEqual(touchTarget);
  expect(await Surfaces.scrollsSideways()).toBe(false);

  await Surfaces.openPopover();
  const inPopover = Surfaces.popover()
    .getByRole('button', { name: 'Dismiss' })
    .first();
  const popoverBox = await inPopover.boundingBox();
  expect(popoverBox?.height).toBeGreaterThanOrEqual(touchTarget);
  expect(await Surfaces.scrollsSideways()).toBe(false);
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 1280, height: 800 });
});
