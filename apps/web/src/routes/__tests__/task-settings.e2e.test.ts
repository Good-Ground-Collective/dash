import { expect, type Locator, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { BenchSlotsDriver } from '#support/tasks/bench-slots-driver.ts';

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

  static limits(name: string): Locator {
    return page.getByRole('group', { name: `${name} limits` });
  }

  static async savedLimits(): Promise<
    | {
        taskTimeLimitMinutes: number;
        chatSilenceLimitMinutes: number;
        chatIdleTimeoutMinutes: number;
      }
    | undefined
  > {
    const response = await page.request.get(
      `${missionControl}/api/tasks/settings`,
    );
    return z
      .object({
        benches: z.array(
          z.object({
            benchId: z.string(),
            taskTimeLimitMinutes: z.number(),
            chatSilenceLimitMinutes: z.number(),
            chatIdleTimeoutMinutes: z.number(),
          }),
        ),
      })
      .parse(await response.json())
      .benches.find((one) => one.benchId === attic);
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

test('each bench lists its limits in minutes, at the defaults until saved', async () => {
  await TaskSettings.open();

  const attics = TaskSettings.limits('Attic');
  await expect(attics.getByLabel('Task time limit (minutes)')).toHaveValue(
    '30',
  );
  await expect(attics.getByLabel('Chat silence limit (minutes)')).toHaveValue(
    '60',
  );
  await expect(attics.getByLabel('Chat idle timeout (minutes)')).toHaveValue(
    '15',
  );
  await expect(TaskSettings.limits('Studio Mac')).toBeVisible();
  await expect(attics).toContainText(
    'counts only time the agent works without replying',
  );
});

test('saving the limits sends them and shows Saved', async () => {
  await TaskSettings.open();

  const attics = TaskSettings.limits('Attic');
  await attics.getByLabel('Task time limit (minutes)').fill('90');
  await attics.getByLabel('Chat silence limit (minutes)').fill('120');
  await attics.getByLabel('Chat idle timeout (minutes)').fill('5');
  await TaskSettings.save();

  await expect(page.getByRole('status')).toHaveText('Saved');
  expect(await TaskSettings.savedLimits()).toMatchObject({
    taskTimeLimitMinutes: 90,
    chatSilenceLimitMinutes: 120,
    chatIdleTimeoutMinutes: 5,
  });
  await TaskSettings.open();
  await expect(
    TaskSettings.limits('Attic').getByLabel('Task time limit (minutes)'),
  ).toHaveValue('90');
  expect(await TaskSettings.defaultBench()).toBe(studioMac);
});

test('a limit outside its range is refused with a message and nothing is saved', async () => {
  await TaskSettings.open();

  await TaskSettings.limits('Attic')
    .getByLabel('Chat idle timeout (minutes)')
    .fill('121');
  await TaskSettings.save();

  await expect(page.getByRole('alert')).toContainText('1 to 120');
  await expect(page.getByRole('status')).toHaveCount(0);
  expect(await TaskSettings.savedLimits()).toMatchObject({
    chatIdleTimeoutMinutes: 15,
  });
});

test('at 390 px the form fits without scrolling sideways', async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  await TaskSettings.open();

  const overflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  await expect(TaskSettings.limits('Attic')).toBeVisible();
});

for (const colorScheme of ['light', 'dark'] as const) {
  for (const width of [1280, 390]) {
    test(`slots are saved, cleared and refused out of range, ${colorScheme} at ${width} px`, async () => {
      await page.emulateMedia({ colorScheme });
      await page.setViewportSize({ width, height: 900 });
      const slots = new BenchSlotsDriver({
        page,
        missionControl,
        benchName: 'Studio Mac',
        benchId: studioMac,
      });
      await TaskSettings.open();
      await expect(slots.field()).toHaveValue('');
      await expect(slots.pill()).toHaveText('2 of 2 in use');

      await slots.field().fill('4');
      await TaskSettings.save();
      await expect(page.getByRole('status')).toHaveText('Saved');
      await expect(slots.pill()).toHaveText('2 of 4 in use');
      await TaskSettings.open();
      await expect(slots.field()).toHaveValue('4');

      await slots.field().fill('');
      await TaskSettings.save();
      await expect(page.getByRole('status')).toHaveText('Saved');
      await expect(slots.pill()).toHaveText('2 of 2 in use');
      await expect(slots.field()).toHaveValue('');
      expect(await slots.saved()).toBe(2);

      await slots.field().fill('33');
      await TaskSettings.save();
      await expect(page.getByRole('alert')).toHaveText('Slots must be 1 to 32');
      await expect(slots.field()).toHaveAccessibleDescription(
        'Slots must be 1 to 32',
      );
      await expect(page.getByRole('status')).toHaveCount(0);
      await expect(slots.field()).toHaveValue('33');
      expect(await slots.saved()).toBe(2);

      expect(await slots.pillLeadsField()).toBe(true);
      expect(await slots.sidewaysOverflow()).toBeLessThanOrEqual(0);
    });
  }
}

test('slots that are not a number are refused inline and nothing is saved', async () => {
  const slots = new BenchSlotsDriver({
    page,
    missionControl,
    benchName: 'Studio Mac',
    benchId: studioMac,
  });
  await TaskSettings.open();
  await slots.field().fill('4');
  await TaskSettings.save();
  await expect(page.getByRole('status')).toHaveText('Saved');

  await slots.field().pressSequentially('e');
  await TaskSettings.save();

  await expect(page.getByRole('alert')).toHaveText('Slots must be 1 to 32');
  await expect(slots.field()).toHaveAccessibleDescription(
    'Slots must be 1 to 32',
  );
  await expect(page.getByRole('status')).toHaveCount(0);
  expect(await slots.saved()).toBe(4);
});
