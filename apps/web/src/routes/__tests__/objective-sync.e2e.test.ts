import { expect, test } from '@playwright/test';
import { z } from 'zod';
import { desktop, phone } from './support/layout/tap-targets.ts';
import { ObjectivesPageDriver } from './support/objectives/objectives-page-driver.ts';
import {
  SyncPageDriver,
  syncEpicPath as epicPath,
} from './support/objectives/sync/sync-page-driver.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

let driver: SyncPageDriver;

test.beforeEach(async ({ page }, testInfo) => {
  const { missionControlUrl: missionControl } = projectSettingsSchema.parse(
    testInfo.project.metadata,
  );
  driver = new SyncPageDriver({ page, missionControl });
  const objectives = new ObjectivesPageDriver({ page, missionControl });
  await driver.stub('/api/auth/__stub/reset');
  await driver.stub('/api/auth/__stub/sign-in');
  await objectives.connectGithub();
  await objectives.scenario('populated');
  await page.clock.install();
});

test('the header says when the objective last synced', async () => {
  await driver.open();

  await expect(driver.region()).toContainText('Synced 6 minutes ago');
  await expect(driver.button()).toBeEnabled();
  await expect(driver.region().getByRole('alert')).toHaveCount(0);
});

test('a connection never read, or whose latest read failed, says so', async () => {
  await driver.stub('/objectives/__stub/scenario?name=sync-error');
  await driver.stub('/objectives/__stub/sync-read?minutesAgo=never');
  await driver.open();

  await expect(driver.region()).toContainText('Not synced yet');
  await expect(driver.region().getByRole('note')).toHaveText(
    'GitHub rate-limited the read.',
  );
  await expect(driver.region().getByRole('alert')).toHaveCount(0);
});

test('Sync now keeps the tab, shows Syncing…, then just synced until the cooldown ends', async ({
  page,
}) => {
  await driver.open(`${epicPath}?tab=work`);

  await driver.press();
  expect(await driver.requests()).toEqual([`${epicPath}/sync`]);
  await expect(driver.button()).toHaveText('Syncing…');
  await expect(driver.button()).toBeDisabled();

  await driver.finish({ status: 'synced', connectionId: 'another' });
  await expect(driver.button()).toHaveText('Syncing…');

  await driver.finish({ status: 'synced' });
  await expect(driver.region()).toContainText('Synced just now');
  await expect(driver.button()).toHaveText('Sync now');
  await expect(driver.button()).toBeDisabled();
  await expect(page).toHaveURL(/\?tab=work/u);

  await page.clock.fastForward('01:00');
  await expect(driver.button()).toBeEnabled();
});

test('a stale read reads as just synced', async () => {
  await driver.open();
  await driver.press();

  await driver.finish({ status: 'stale' });

  await expect(driver.region()).toContainText('Synced just now');
});

for (const [status, message] of [
  ['skipped', 'GitHub’s rate limit is used up; Dash reads again after 14:05.'],
  ['failed', 'The token was revoked.'],
] as const) {
  test(`a ${status} read says why, and the page loads again`, async () => {
    await driver.open();
    await driver.press();
    await driver.stub('/objectives/__stub/sync-read?minutesAgo=2');

    await driver.finish({ status, message });

    await expect(driver.region().getByRole('alert')).toHaveText(message);
    await expect(driver.region()).toContainText('Synced 2 minutes ago');
    await expect(driver.button()).toHaveText('Sync now');
  });
}

test('with no finish event for 2 minutes the button stops waiting', async ({
  page,
}) => {
  await driver.open();
  await driver.press();
  await page.clock.fastForward('01:50');
  await expect(driver.button()).toHaveText('Syncing…');

  await driver.stub('/objectives/__stub/sync-read?minutesAgo=1');
  await page.clock.fastForward('00:15');

  await expect(driver.button()).toHaveText('Sync now');
  await expect(driver.button()).toBeEnabled();
  await expect(driver.region()).toContainText(/Synced [1-4] minutes? ago/u);
  await expect(driver.region()).not.toContainText('6 minutes');
});

test('a cooldown refusal counts down and keeps the button off', async ({
  page,
}) => {
  await driver.stub('/objectives/__stub/sync-answer?name=cooldown');
  await driver.open();

  await driver.press();

  await expect(driver.region().getByRole('timer')).toHaveText(
    /^Try again in 4[012] s$/u,
  );
  await expect(driver.region().getByRole('alert')).toHaveText(
    'Sync is cooling down',
  );
  await expect(driver.button()).toBeDisabled();

  await page.clock.fastForward('00:45');
  await expect(driver.button()).toBeEnabled();
  await expect(driver.region().getByRole('timer')).toHaveCount(0);
  await expect(driver.region().getByRole('alert')).toHaveCount(0);
});

test('any other refusal shows inline', async () => {
  await driver.stub('/objectives/__stub/sync-answer?name=gone');
  await driver.open();

  await driver.press();

  await expect(driver.region().getByRole('alert')).toHaveText(
    'This objective is no longer in your trackers.',
  );
  await expect(driver.button()).toBeEnabled();
});

test('a refusal does not follow to the next objective', async ({ page }) => {
  await driver.stub('/objectives/__stub/sync-answer?name=gone');
  await driver.open();
  await driver.press();
  await expect(driver.region().getByRole('alert')).toBeVisible();

  await page.evaluate(() => {
    const link = document.createElement('a');
    link.href = '/objectives/E_billing';
    link.textContent = 'Next objective';
    document.querySelector('main')?.prepend(link);
  });
  await page.getByRole('link', { name: 'Next objective' }).click();

  await expect(
    page.getByRole('heading', { name: 'Billing page' }),
  ).toBeVisible();
  await expect(driver.region()).toContainText('Synced 6 minutes ago');
  await expect(driver.region().getByRole('alert')).toHaveCount(0);
});

test('without JavaScript, Sync now posts and stays on the tab', async ({
  browser,
  baseURL,
  page,
}) => {
  const context = await browser.newContext({
    baseURL: baseURL ?? '',
    javaScriptEnabled: false,
    storageState: await page.context().storageState(),
  });
  const plain = await context.newPage();
  await plain.goto(`${epicPath}?tab=work`);

  await driver.button(plain).click();

  await expect(plain).toHaveURL(/\?tab=work&\/syncNow/u);
  await expect.poll(() => driver.requests()).toEqual([`${epicPath}/sync`]);
  await expect(driver.region(plain)).toContainText('Synced 6 minutes ago');

  await driver.stub('/objectives/__stub/sync-answer?name=cooldown');
  await driver.button(plain).click();
  await expect(driver.region(plain).getByRole('timer')).toHaveText(
    'Try again in 42 s',
  );
  await expect(driver.region(plain).getByRole('alert')).toHaveText(
    'Sync is cooling down',
  );
  await expect(plain).toHaveURL(/\?tab=work&\/syncNow/u);
  await context.close();
});

for (const [beside, mission, chat, control] of [
  ['a running mission’s controls', 'running', 'running', 'summary'],
  ['Start mission', 'none', 'none', 'button'],
] as const) {
  test(`the row stays one row beside ${beside}`, async ({ page }) => {
    await driver.stub(`/objectives/__stub/mission?name=${mission}`);
    await driver.stub(`/objectives/__stub/mission-chat?state=${chat}`);
    for (const size of [phone, desktop]) {
      await page.setViewportSize(size);
      await driver.open();
      const synced = driver.region().getByText('Synced 6 minutes ago');
      const controls = page.locator('[data-part="objective-actions"]');
      const last = controls.locator(control).last();
      await expect(last).toBeVisible();

      const [left, button, right] = await Promise.all(
        [synced, driver.button(), last].map(async (part) => part.boundingBox()),
      );
      const middles = [left, button, right].map(
        (box) => (box?.y ?? Number.NaN) + (box?.height ?? 0) / 2,
      );
      expect(Math.max(...middles) - Math.min(...middles)).toBeLessThan(4);
      expect((left?.x ?? 0) + (left?.width ?? 0)).toBeLessThanOrEqual(
        button?.x ?? 0,
      );
      expect((right?.x ?? 0) + (right?.width ?? 0)).toBeLessThanOrEqual(
        size.width,
      );
      await expect(driver.button()).toHaveText('Sync now');
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(size.width);
    }
  });
}
