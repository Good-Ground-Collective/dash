import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';
import {
  MissionPageDriver,
  missionEpicPath,
} from './support/objectives/mission/mission-page-driver.ts';
import { ObjectivesPageDriver } from './support/objectives/objectives-page-driver.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

test.describe.configure({ mode: 'serial' });

let page: Page;
let mission: MissionPageDriver;

test.beforeAll(async ({ browser, baseURL }, testInfo) => {
  const { missionControlUrl: missionControl } = projectSettingsSchema.parse(
    testInfo.project.metadata,
  );
  const context = await browser.newContext({ baseURL: baseURL ?? '' });
  page = await context.newPage();
  mission = new MissionPageDriver({ page, missionControl });
  const objectives = new ObjectivesPageDriver({ page, missionControl });
  await page.request.post(`${missionControl}/api/auth/__stub/reset`);
  await page.request.post(`${missionControl}/api/auth/__stub/sign-in`);
  await objectives.connectGithub();
  await objectives.scenario('populated');
});

test('planned waves list finished tickets in the wave they were planned in', async () => {
  await mission.setMission('planned');
  await page.goto(missionEpicPath);

  const waves = mission
    .region()
    .getByRole('list', { name: 'Waves' })
    .locator('> li');
  await expect(waves).toHaveCount(3);
  await expect(waves.nth(0)).toContainText('Wave 1');
  await expect(waves.nth(0)).toContainText('Done · 2 of 2');
  await expect(waves.nth(0)).toContainText('#40');
  await expect(waves.nth(1)).toContainText('Now · 0 of 4');
  await expect(waves.nth(1)).toHaveAttribute('aria-current', 'step');
  await expect(waves.nth(2)).toContainText('Blocked · 0 of 1');
});

test('the waves fit a 20rem column', async () => {
  await mission.setMission('unlisted');
  await page.goto(missionEpicPath);
  const waves = mission.region().getByRole('list', { name: 'Waves' });

  const overflow = await waves.evaluate((list) => {
    const column = list.parentElement;
    if (column === null) throw new Error('The waves have no column.');
    column.style.width = '20rem';
    const edge = column.getBoundingClientRect().right;
    return {
      scrolled: column.scrollWidth - column.clientWidth,
      past: [...column.querySelectorAll('*')].filter(
        (element) => element.getBoundingClientRect().right > edge + 0.5,
      ).length,
    };
  });

  expect(overflow).toEqual({ scrolled: 0, past: 0 });
});
