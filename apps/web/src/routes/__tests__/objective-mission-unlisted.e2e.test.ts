import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';
import {
  MissionPageDriver,
  missionEpicPath,
} from './support/objectives/mission/mission-page-driver.ts';
import { MissionStubItems } from './support/objectives/mission/mission-stub-items.ts';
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

test('an action Dash has no words for is listed under Other actions with its reference, title and raw action', async () => {
  await mission.setMission('unlisted');
  await page.goto(missionEpicPath);

  const section = mission.region().locator('section', {
    has: page.getByRole('heading', { name: 'Other actions' }),
  });
  const row = section
    .getByRole('list', { name: 'Actions Dash has no words for' })
    .getByRole('listitem');
  await expect(row).toHaveCount(1);
  await expect(row).toContainText(/^long-repository-name-/u);
  await expect(row).toContainText(/#4821/u);
  await expect(row).toContainText('Retire the old sync worker');
  await expect(row.locator('code')).toHaveText('abandon');
  expect(MissionStubItems.longQualifiedId()).toHaveLength(183);
});
