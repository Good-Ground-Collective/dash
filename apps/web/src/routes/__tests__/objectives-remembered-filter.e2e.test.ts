import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

test.describe.configure({ mode: 'serial' });

let page: Page;
let missionControl = '';

test.beforeAll(async ({ browser, baseURL }, testInfo) => {
  missionControl = projectSettingsSchema.parse(
    testInfo.project.metadata,
  ).missionControlUrl;
  const context = await browser.newContext({ baseURL: baseURL ?? '' });
  page = await context.newPage();
  await page.request.post(`${missionControl}/api/auth/__stub/reset`);
  await page.request.post(`${missionControl}/api/auth/__stub/sign-in`);
  await page.request.post(
    `${missionControl}/objectives/__stub/scenario?name=populated`,
  );
  await page.request.post(`${missionControl}/objectives/__stub/clear-filter`);
});

test.afterAll(async () => {
  await page.request.post(`${missionControl}/objectives/__stub/clear-filter`);
});

class Saving {
  static async after(change: () => Promise<void>): Promise<void> {
    const saved = page.waitForResponse((response) =>
      response.url().includes('?/filter'),
    );
    await change();
    await saved;
  }
}

test('a bare visit opens on the filter last chosen, and a URL with a filter wins over it', async () => {
  await page.goto('/objectives');
  await Saving.after(() =>
    page.getByRole('link', { name: /^Show done/u }).click(),
  );
  await Saving.after(() =>
    page
      .getByRole('group', { name: 'Priority' })
      .getByRole('link', { name: /^No priority/u })
      .click(),
  );
  await expect(page).toHaveURL(/\/objectives\?show=done&priority=none$/u);

  await page.goto('/objectives');
  await expect(page).toHaveURL(/\/objectives\?show=done&priority=none$/u);
  await expect(
    page.getByRole('region', { name: 'Objectives', exact: true }),
  ).toContainText('Private beta');
  await expect(
    page
      .getByRole('group', { name: 'Priority' })
      .getByRole('link', { name: /^No priority/u }),
  ).toContainText('on');

  await page.goto('/objectives?due=week');
  await expect(page).toHaveURL(/\/objectives\?due=week$/u);
  await expect(
    page
      .getByRole('group', { name: 'Priority' })
      .getByRole('link', { name: /^No priority/u }),
  ).not.toContainText('on');

  await Saving.after(() =>
    page.getByRole('link', { name: /^This week/u }).click(),
  );
  await expect(page).toHaveURL(/\/objectives\?due=$/u);

  await page.goto('/objectives');
  await expect(page).toHaveURL(/\/objectives$/u);
  await expect(
    page.getByRole('region', { name: 'Objectives', exact: true }),
  ).not.toContainText('Private beta');
});
