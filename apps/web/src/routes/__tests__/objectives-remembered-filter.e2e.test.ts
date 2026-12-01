import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { ObjectivesPageDriver } from './support/objectives/objectives-page-driver.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

test.describe.configure({ mode: 'serial' });

let page: Page;
let missionControl = '';
let objectives: ObjectivesPageDriver;

test.beforeAll(async ({ browser, baseURL }, testInfo) => {
  missionControl = projectSettingsSchema.parse(
    testInfo.project.metadata,
  ).missionControlUrl;
  const context = await browser.newContext({ baseURL: baseURL ?? '' });
  page = await context.newPage();
  objectives = new ObjectivesPageDriver({ page, missionControl });
  await page.request.post(`${missionControl}/api/auth/__stub/reset`);
  await page.request.post(`${missionControl}/api/auth/__stub/sign-in`);
  await objectives.connectGithub();
  await objectives.scenario('populated');
});

test.afterAll(async () => {
  await page.request.post(`${missionControl}/objectives/__stub/clear-filter`);
});

/** Waits for the page to save the filter after a change, so the next visit reads it. */
class Saving {
  static async after(change: () => Promise<void>): Promise<void> {
    const saved = page.waitForResponse((response) =>
      response.url().includes('?/filter'),
    );
    await change();
    await saved;
  }

  /** Saves Show done and No priority, as a person would through the Filter popover. */
  static async doneAndNoPriority(): Promise<void> {
    await objectives.open();
    await Saving.after(() => objectives.toggle('Show', 'Done'));
    await Saving.after(() => objectives.toggle('Priority', 'No priority'));
    await page.keyboard.press('Escape');
    await expect(page).toHaveURL(/\/objectives\?show=done&priority=none$/u);
  }
}

test('a bare visit opens on the filter last chosen, and a URL with a filter wins over it', async () => {
  await Saving.doneAndNoPriority();

  await page.goto('/objectives');
  await expect(page).toHaveURL(/\/objectives\?show=done&priority=none$/u);
  await expect(objectives.main()).toContainText('Private beta');
  await expect(objectives.removeButtons()).toHaveText([
    /Show: Done/u,
    /Priority: No priority/u,
  ]);

  await page.goto('/objectives?due=week');
  await expect(page).toHaveURL(/\/objectives\?due=week$/u);
  await expect(objectives.removeButtons()).toHaveText([/Due: This week/u]);
});

test('removing the last token stays cleared after a reload and a bare visit', async () => {
  await Saving.doneAndNoPriority();

  await Saving.after(() =>
    objectives.main().getByRole('button', { name: 'Remove Show Done' }).click(),
  );
  await Saving.after(() =>
    objectives
      .main()
      .getByRole('button', { name: 'Remove Priority No priority' })
      .click(),
  );
  await expect(page).toHaveURL(/\/objectives\?show=&priority=$/u);
  await expect(objectives.removeButtons()).toHaveCount(0);

  await page.reload();
  await expect(page).toHaveURL(/\/objectives\?show=&priority=$/u);
  await expect(objectives.removeButtons()).toHaveCount(0);

  await page.goto('/objectives');
  await expect(page).toHaveURL(/\/objectives$/u);
  await expect(objectives.removeButtons()).toHaveCount(0);
  await expect(objectives.main()).not.toContainText('Private beta');
});

test('unchecking the last value in a group stays cleared after a reload', async () => {
  await objectives.open();
  await Saving.after(() => objectives.toggle('Due', 'No date'));
  await Saving.after(() => objectives.toggle('Due', 'No date'));
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL(/\/objectives\?due=$/u);

  await page.reload();
  await expect(page).toHaveURL(/\/objectives\?due=$/u);
  await expect(objectives.removeButtons()).toHaveCount(0);
});

test('Clear stays cleared after a reload and a bare visit', async () => {
  await Saving.doneAndNoPriority();

  await Saving.after(() =>
    objectives
      .main()
      .getByRole('button', { name: 'Clear', exact: true })
      .click(),
  );
  await expect(page).toHaveURL(/\/objectives\?show=$/u);
  await expect(objectives.removeButtons()).toHaveCount(0);

  await page.reload();
  await expect(page).toHaveURL(/\/objectives\?show=$/u);
  await expect(objectives.removeButtons()).toHaveCount(0);

  await page.goto('/objectives');
  await expect(page).toHaveURL(/\/objectives$/u);
  await expect(objectives.main()).not.toContainText('Private beta');
});

test('at 390px the sheet’s Clear stays cleared after a reload', async () => {
  await Saving.doneAndNoPriority();
  await page.setViewportSize({ width: 390, height: 844 });

  await objectives.filterButton().click();
  const sheet = objectives.filterSheet();
  await expect(sheet).toBeVisible();
  await Saving.after(() =>
    sheet.getByRole('button', { name: 'Clear', exact: true }).click(),
  );
  await expect(page).toHaveURL(/\/objectives\?show=$/u);

  await page.reload();
  await expect(page).toHaveURL(/\/objectives\?show=$/u);
  await expect(objectives.removeButtons()).toHaveCount(0);
  await page.setViewportSize({ width: 1280, height: 800 });
});
