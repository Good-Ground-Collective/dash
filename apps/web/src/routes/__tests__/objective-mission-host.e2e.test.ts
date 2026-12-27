import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { desktop, phone, TapTargets } from './support/layout/tap-targets.ts';
import {
  MissionPageDriver,
  missionEpicPath as epicPath,
} from './support/objectives/mission/mission-page-driver.ts';
import { MissionStartDriver } from './support/objectives/mission/mission-start-driver.ts';
import { ObjectivesPageDriver } from './support/objectives/objectives-page-driver.ts';
import { ScreenShot } from './support/visual/screen-shot.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

test.describe.configure({ mode: 'serial' });

let page: Page;
let mission: MissionPageDriver;
let start: MissionStartDriver;

test.beforeAll(async ({ browser, baseURL }, testInfo) => {
  const { missionControlUrl: missionControl } = projectSettingsSchema.parse(
    testInfo.project.metadata,
  );
  const context = await browser.newContext({ baseURL: baseURL ?? '' });
  page = await context.newPage();
  mission = new MissionPageDriver({ page, missionControl });
  start = new MissionStartDriver({ page, missionControl });
  const objectives = new ObjectivesPageDriver({ page, missionControl });
  await page.request.post(`${missionControl}/api/auth/__stub/reset`);
  await page.request.post(`${missionControl}/api/auth/__stub/sign-in`);
  await objectives.connectGithub();
  await objectives.scenario('populated');
  await start.seed();
});

test.beforeEach(async () => {
  await page.setViewportSize(desktop);
  await mission.setMission('none');
  await start.readiness('ready');
  await start.answerStart('ok');
  await start.chat('none');
});

test('a container mission shows no Host pill or switch, and starts without a confirmation', async () => {
  const sheet = await start.open(epicPath);

  await expect(start.hostRow()).toContainText('Ready');
  await expect(start.hostRow()).not.toContainText('Host', {
    useInnerText: true,
  });
  await expect(sheet.getByRole('switch')).toHaveCount(0);

  expect(await start.postedHostConfirmation()).toBeNull();
  await expect(page).toHaveURL(`/tasks/${MissionStartDriver.THREAD_ID}`);
  expect((await start.received()).started.at(-1)).not.toHaveProperty(
    'hostConfirmed',
  );
});

test('a host mission starts only once the Mac run is switched on by keyboard', async () => {
  await start.readiness('host');
  await start.open(epicPath);

  const row = start.hostRow();
  await expect(row).toContainText('Marked for a Mac host: acme/app#7.');
  await expect(row.getByText('Host', { exact: true })).toBeVisible();
  await expect(row).not.toContainText('Warning');
  await expect(row.getByText('Run on Mac', { exact: true })).toBeVisible();
  const confirm = start.hostSwitch();
  await expect(confirm).not.toBeChecked();
  await expect(confirm).toHaveAccessibleDescription(
    'Marked for a Mac host: acme/app#7.',
  );
  await expect(start.submit()).toBeDisabled();
  await TapTargets.expectTallEnough(confirm);

  await confirm.focus();
  await page.keyboard.press('Space');
  await expect(confirm).toBeChecked();
  await expect(start.submit()).toBeEnabled();
  await page.keyboard.press('Enter');
  await expect(confirm).not.toBeChecked();
  await expect(start.submit()).toBeDisabled();
  await page.keyboard.press('Enter');

  expect(await start.postedHostConfirmation()).toBe('true');
  await expect(page).toHaveURL(`/tasks/${MissionStartDriver.THREAD_ID}`);
  expect((await start.received()).started.at(-1)).toMatchObject({
    hostConfirmed: true,
  });
});

test('the Mac run is off again after the sheet is reopened, or the agent or bench changes', async () => {
  await start.readiness('host');
  const sheet = await start.open(epicPath);
  const confirm = start.hostSwitch();
  const switchOn = async (): Promise<void> => {
    await confirm.click();
    await expect(confirm).toBeChecked();
  };
  const expectOff = async (): Promise<void> => {
    await expect(sheet.locator('section[aria-busy="false"]')).toBeVisible();
    await expect(confirm).not.toBeChecked();
    await expect(start.submit()).toBeDisabled();
  };

  await switchOn();
  await sheet.getByRole('button', { name: 'Cancel' }).click();
  await expect(start.sheet()).toHaveCount(0);
  await start.trigger().click();
  await expectOff();

  await switchOn();
  await sheet.getByRole('radio', { name: /Triage/u }).check();
  await expectOff();
  await sheet.getByRole('radio', { name: /Goodie/u }).check();
  await expectOff();

  await switchOn();
  await sheet.getByText('Run settings').click();
  await sheet.getByLabel('Bench').selectOption('');
  await expectOff();
});

test('a host mission with no Mac to run on shows Blocked with its fix, and no switch', async () => {
  await start.readiness('host-blocked');
  const sheet = await start.open(epicPath);

  const row = start.hostRow();
  await expect(row.getByText('Host', { exact: true })).toBeVisible();
  await expect(row).toContainText('Blocked');
  await expect(row.getByRole('link')).toHaveCount(1);
  await expect(sheet.getByRole('switch')).toHaveCount(0);
  await expect(start.submit()).toBeDisabled();
});

test('a start refused for want of a Mac bench says so', async () => {
  await start.answerStart('needs-mac');
  const sheet = await start.open(epicPath);

  await start.submit().click();

  await expect(sheet.getByRole('alert')).toContainText(
    'This mission needs a Mac bench.',
  );
});

test('work marked for a host after the sheet loaded is refused, then confirmed and started', async () => {
  const sheet = await start.open(epicPath);
  await expect(start.submit()).toBeEnabled();
  await start.readiness('host');

  await start.submit().click();

  await expect(sheet.getByRole('alert')).toContainText(
    'This mission runs on the Mac itself and needs your confirmation.',
  );
  await expect(
    start.hostRow().getByText('Host', { exact: true }),
  ).toBeVisible();
  await expect(start.hostSwitch()).not.toBeChecked();
  await expect(start.submit()).toBeDisabled();

  await start.hostSwitch().click();
  await start.submit().click();

  await expect(page).toHaveURL(`/tasks/${MissionStartDriver.THREAD_ID}`);
  expect((await start.received()).started.at(-1)).toMatchObject({
    hostConfirmed: true,
  });
});

test('a refusal that asks for a Mac run scrolls its switch into view', async () => {
  await page.setViewportSize({ width: phone.width, height: 640 });
  const sheet = await start.open(epicPath);
  await expect(start.submit()).toBeEnabled();
  await sheet.getByText('Run settings').click();
  await expect(sheet.getByLabel('Bench')).toBeVisible();
  await sheet.locator('.body').evaluate((body) => {
    body.scrollTop = body.scrollHeight;
  });
  await expect(start.hostRow()).not.toBeInViewport();
  await start.readiness('host');

  await start.submit().click();

  await expect(sheet.getByRole('alert')).toContainText(
    'This mission runs on the Mac itself and needs your confirmation.',
  );
  await expect(start.hostSwitch()).toBeInViewport({ ratio: 1 });
  await expect(start.hostSwitch()).not.toBeFocused();
});

test('a Mac run switched on for one objective is off on the next one reached without a page load', async () => {
  await start.readiness('host');
  await page.goto(epicPath);
  await page.evaluate(() => {
    document.documentElement.dataset.sameDocument = 'true';
  });
  await page.getByRole('link', { name: '← Objectives' }).click();
  await page.locator('a[href="/objectives/PVT_launch"]').click();
  await expect(page).toHaveURL('/objectives/PVT_launch');
  await start.trigger().click();
  await start.hostSwitch().click();
  await expect(start.hostSwitch()).toBeChecked();

  await page.evaluate(() => history.go(-2));

  await expect(page).toHaveURL(epicPath);
  await expect(start.sheet()).toHaveCount(0);
  await start.trigger().click();
  await expect(start.hostSwitch()).not.toBeChecked();
  await expect(start.submit()).toBeDisabled();
  await expect(page.locator('html')).toHaveAttribute(
    'data-same-document',
    'true',
  );
});

for (const viewport of [
  { name: 'desktop', size: desktop },
  { name: 'phone', size: phone },
]) {
  for (const scheme of ['light', 'dark'] as const) {
    test(`the Host row fits ${viewport.name} width in ${scheme}`, async ({
      baseURL,
    }, testInfo) => {
      await start.readiness('host', 'acme/app#7, acme/app#12, acme/app#31');
      await page
        .context()
        .addCookies([{ name: 'dash-mode', value: scheme, url: baseURL ?? '' }]);
      await page.setViewportSize(viewport.size);
      const sheet = await start.open(epicPath);
      await expect(page.locator('html')).toHaveAttribute('data-mode', scheme);
      const shot = async (state: string): Promise<void> => {
        await start.hostRow().scrollIntoViewIfNeeded();
        await ScreenShot.attachWindow({
          page,
          name: `mission-start-host-${state}-${viewport.name}-${scheme}.png`,
          testInfo,
        });
      };

      await expect(start.hostSwitch()).not.toBeChecked();
      expect(await mission.horizontalOverflow()).toBeLessThanOrEqual(0);
      await shot('unconfirmed');
      await start.hostSwitch().click();
      await expect(start.hostSwitch()).toBeChecked();
      await shot('confirmed');

      await sheet.getByRole('button', { name: 'Cancel' }).click();
      await expect(start.sheet()).toHaveCount(0);
    });
  }
}
