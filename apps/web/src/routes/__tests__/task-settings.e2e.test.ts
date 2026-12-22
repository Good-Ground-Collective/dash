import { expect, type Locator, type Page, test } from '@playwright/test';
import { z } from 'zod';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

const studioMac = '30000000-0000-4000-8000-000000000001';
const attic = '30000000-0000-4000-8000-000000000002';
const oldLinux = '30000000-0000-4000-8000-000000000003';

test.describe.configure({ mode: 'serial' });

let page: Page;
let missionControl = '';

/** Settings → Tasks as the person sees it. */
class TaskSettings {
  /** Opens Settings → Tasks and waits for the page to hydrate before the form is used. */
  static async open(): Promise<void> {
    await page.goto('/settings/tasks');
    await page.waitForLoadState('networkidle');
  }

  static bench(name: string): Locator {
    return page.getByRole('radio', { name: new RegExp(`^${name}`, 'u') });
  }

  static async defaultBench(): Promise<string | null> {
    const response = await page.request.get(
      `${missionControl}/api/tasks/settings`,
    );
    return z
      .object({ defaultBenchId: z.string().nullable() })
      .parse(await response.json()).defaultBenchId;
  }

  static async save(): Promise<void> {
    await page.getByRole('button', { name: 'Save' }).click();
  }
}

test.beforeAll(async ({ browser, baseURL }, testInfo) => {
  missionControl = projectSettingsSchema.parse(
    testInfo.project.metadata,
  ).missionControlUrl;
  const context = await browser.newContext({ baseURL: baseURL ?? '' });
  page = await context.newPage();
});

test.beforeEach(async () => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.request.post(`${missionControl}/api/auth/__stub/reset`);
  await page.request.post(`${missionControl}/api/auth/__stub/sign-in`);
});

test('Tasks is listed under Agents and opens the page with the saved default bench chosen', async () => {
  await page.goto('/settings/benches');
  await page
    .getByRole('navigation', { name: 'Settings' })
    .getByRole('link', { name: 'Tasks' })
    .click();

  await expect(page).toHaveURL(/\/settings\/tasks$/u);
  await expect(
    page.getByRole('heading', { name: 'Tasks', level: 1 }),
  ).toBeVisible();
  await expect(TaskSettings.bench('Studio Mac')).toBeChecked();
});

test('each bench shows whether it is online and whether it can run tasks', async () => {
  await TaskSettings.open();

  const studio = page.locator('label', { hasText: 'Studio Mac' });
  await expect(studio).toContainText('Online');
  await expect(studio).toContainText('Ready');
  const atticBench = page.locator('label', { hasText: 'Attic' });
  await expect(atticBench).toContainText('Offline');
  await expect(atticBench).toContainText('Ready');
  await expect(page.locator('label', { hasText: 'Old Linux' })).toContainText(
    'Pair again to allow tasks',
  );
  await expect(page.locator('label', { hasText: 'Desk' })).toContainText(
    'Cannot run tasks: Node is missing',
  );
});

test('choosing a default bench saves it and shows it as saved', async () => {
  await TaskSettings.open();

  await TaskSettings.bench('Attic').check();
  await TaskSettings.save();

  await expect(page.getByRole('status')).toHaveText('Saved');
  await expect(TaskSettings.bench('Attic')).toBeChecked();
  expect(await TaskSettings.defaultBench()).toBe(attic);
});

test('None clears the default bench', async () => {
  await TaskSettings.open();
  expect(await TaskSettings.defaultBench()).toBe(studioMac);

  await page.getByRole('radio', { name: 'None' }).check();
  await TaskSettings.save();

  await expect(page.getByRole('status')).toHaveText('Saved');
  await expect(page.getByRole('radio', { name: 'None' })).toBeChecked();
  expect(await TaskSettings.defaultBench()).toBeNull();
});

test('saving twice keeps the chosen bench selected', async () => {
  await TaskSettings.open();

  await TaskSettings.bench('Attic').check();
  await TaskSettings.save();
  await expect(page.getByRole('status')).toHaveText('Saved');
  await TaskSettings.save();

  await expect(page.getByRole('status')).toHaveText('Saved');
  await expect(TaskSettings.bench('Attic')).toBeChecked();
  expect(await TaskSettings.defaultBench()).toBe(attic);
});

test('Saved goes away once another bench is chosen', async () => {
  await TaskSettings.open();

  await TaskSettings.bench('Attic').check();
  await TaskSettings.save();
  await expect(page.getByRole('status')).toHaveText('Saved');

  await TaskSettings.bench('Studio Mac').check();

  await expect(page.getByRole('status')).toHaveCount(0);
});

test('a bench not paired for tasks cannot be chosen as the default', async () => {
  await TaskSettings.open();

  await expect(TaskSettings.bench('Old Linux')).toBeDisabled();
  await expect(TaskSettings.bench('Attic')).toBeEnabled();
});

test('a stored default bench that is not paired for tasks stays chosen and can be changed', async () => {
  await page.request.post(
    `${missionControl}/api/tasks/__stub/default-bench?benchId=${oldLinux}`,
  );
  await TaskSettings.open();

  await expect(TaskSettings.bench('Old Linux')).toBeChecked();
  await expect(TaskSettings.bench('Old Linux')).toBeEnabled();

  await TaskSettings.bench('Attic').check();
  await TaskSettings.save();

  await expect(page.getByRole('status')).toHaveText('Saved');
  await expect(TaskSettings.bench('Attic')).toBeChecked();
  expect(await TaskSettings.defaultBench()).toBe(attic);
});
