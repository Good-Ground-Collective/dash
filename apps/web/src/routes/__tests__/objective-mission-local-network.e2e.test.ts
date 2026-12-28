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

test('a mission starts without the local network unless it is switched on', async () => {
  await start.open(epicPath);
  await expect(start.localNetworkSwitch()).not.toBeChecked();

  await start.submit().click();

  await expect(page).toHaveURL(`/tasks/${MissionStartDriver.THREAD_ID}`);
  expect((await start.received()).started.at(-1)).not.toHaveProperty('network');
});

test('a mission switched on by keyboard starts on the local network', async () => {
  await start.open(epicPath);
  const local = start.localNetworkSwitch();
  await TapTargets.expectTallEnough(local);

  await local.focus();
  await page.keyboard.press('Space');
  await expect(local).toBeChecked();
  await start.submit().click();

  await expect(page).toHaveURL(`/tasks/${MissionStartDriver.THREAD_ID}`);
  expect((await start.received()).started.at(-1)).toMatchObject({
    network: 'local',
  });
});

for (const readiness of ['host', 'host-blocked'] as const) {
  test(`a mission answered ${readiness} shows no Local network switch`, async () => {
    await start.readiness(readiness);
    await start.open(epicPath);
    await expect(start.hostRow()).toContainText('Host');

    await expect(start.localNetworkSwitch()).toHaveCount(0);
  });
}

test('a switched-on mission found to run on the host sends no network', async () => {
  await start.open(epicPath);
  await start.localNetworkSwitch().click();
  await start.readiness('host');
  await start.submit().click();
  await expect(start.localNetworkSwitch()).toHaveCount(0);

  await start.hostSwitch().click();
  await start.submit().click();

  await expect(page).toHaveURL(`/tasks/${MissionStartDriver.THREAD_ID}`);
  expect((await start.received()).started.at(-1)).not.toHaveProperty('network');
});

test('the mission page says nothing of the network for an internet mission', async () => {
  await start.chat('running');
  await page.goto(epicPath);

  await expect(mission.runFacts()).toContainText('Studio Mac');
  await expect(mission.runFacts()).not.toContainText('Local network');
});

for (const viewport of [
  { name: 'desktop', size: desktop },
  { name: 'phone', size: phone },
]) {
  for (const scheme of ['light', 'dark'] as const) {
    test(`the local network fits ${viewport.name} width in ${scheme}`, async ({
      baseURL,
    }, testInfo) => {
      await page
        .context()
        .addCookies([{ name: 'dash-mode', value: scheme, url: baseURL ?? '' }]);
      await page.setViewportSize(viewport.size);
      const sheet = await start.open(epicPath);
      await expect(page.locator('html')).toHaveAttribute('data-mode', scheme);
      await expect(sheet.locator('section[aria-busy="false"]')).toBeVisible();
      const shot = async (state: string): Promise<void> => {
        await ScreenShot.attachWindow({
          page,
          name: `local-network-${state}-${viewport.name}-${scheme}.png`,
          testInfo,
        });
      };

      await start.localNetworkSwitch().scrollIntoViewIfNeeded();
      expect(await mission.horizontalOverflow()).toBeLessThanOrEqual(0);
      await shot('sheet-off');
      await start.localNetworkSwitch().click();
      await expect(start.localNetworkSwitch()).toBeChecked();
      await shot('sheet-on');

      await start.chat('running', undefined, 'local');
      await page.goto(epicPath);
      const fact = mission.runFacts().getByText('Local network');
      await fact.scrollIntoViewIfNeeded();
      await expect(fact).toBeVisible();
      expect(await mission.horizontalOverflow()).toBeLessThanOrEqual(0);
      await shot('mission-page');
    });
  }
}
