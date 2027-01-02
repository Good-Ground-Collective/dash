import { expect, test } from '@playwright/test';
import { z } from 'zod';
import { TapTargets } from './support/layout/tap-targets.ts';
import {
  MissionPageDriver,
  missionEpicPath as epicPath,
} from './support/objectives/mission/mission-page-driver.ts';
import { MissionStartDriver } from './support/objectives/mission/mission-start-driver.ts';
import { MissionPreparationDriver } from './support/objectives/mission/preparation/mission-preparation-driver.ts';
import { MissionRepositoryDriver } from './support/objectives/mission/repository/mission-repository-driver.ts';
import { ObjectivesPageDriver } from './support/objectives/objectives-page-driver.ts';
import { ScreenShot } from './support/visual/screen-shot.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });
const chatPath = new RegExp(`/tasks/${MissionStartDriver.THREAD_ID}$`, 'u');
const jiraEpicPath = '/objectives/10011';
const phone = { width: 390, height: 844 };
const wide = { width: 1280, height: 800 };

let mission: MissionPageDriver;
let start: MissionStartDriver;
let prepare: MissionPreparationDriver;
let repository: MissionRepositoryDriver;
let objectives: ObjectivesPageDriver;

test.beforeEach(async ({ page }, testInfo) => {
  const { missionControlUrl: missionControl } = projectSettingsSchema.parse(
    testInfo.project.metadata,
  );
  const drivers = { page, missionControl };
  mission = new MissionPageDriver(drivers);
  start = new MissionStartDriver(drivers);
  prepare = new MissionPreparationDriver(drivers);
  repository = new MissionRepositoryDriver(drivers);
  objectives = new ObjectivesPageDriver(drivers);
  await page.request.post(`${missionControl}/api/auth/__stub/reset`);
  await page.request.post(`${missionControl}/api/auth/__stub/sign-in`);
  await objectives.connectGithub();
  await objectives.scenario('with-jira');
  await repository.listSecondRepository();
  await start.seed();
  await prepare.preparation('no-repository');
});

for (const viewport of [phone, wide]) {
  test.describe(`at ${viewport.width} px`, () => {
    test.use({ viewport });

    test('Start waits for a repository, and posts the one picked', async ({
      page,
    }) => {
      await repository.openSheet(jiraEpicPath);
      await expect(repository.row('github')).toContainText(
        'No repository is picked yet.',
      );
      await expect(start.submit()).toBeDisabled();

      await repository.select().selectOption('acme-labs/api');

      await expect(await repository.baseBranch()).toHaveValue('trunk');
      await expect(start.submit()).toBeEnabled();
      await start.submit().click();
      await expect(page).toHaveURL(chatPath);
      expect((await start.received()).started.at(-1)).toMatchObject({
        repository: 'acme-labs/api',
        baseBranch: 'trunk',
      });
    });

    test('another pick moves the base branch and asks readiness again', async () => {
      await repository.openSheet(jiraEpicPath);
      const branch = await repository.baseBranch();
      await repository.select().selectOption('acme-labs/api');
      await expect(branch).toHaveValue('trunk');

      await repository.select().selectOption('acme-labs/web');

      await expect(branch).toHaveValue('develop');
      await expect.poll(() => repository.lastAsked()).toBe('acme-labs/web');
      await branch.fill('release');
      await start.sheet().getByLabel('Tickets in flight').fill('2');
      await expect
        .poll(async () => (await start.received()).asked.at(-1))
        .toMatchObject({ ticketsInFlight: '2' });
      await expect(start.submit()).toBeEnabled();
      await expect(branch).toHaveValue('release');
      await repository.select().selectOption('');
      await expect(branch).toHaveValue('main');
      await expect(start.submit()).toBeDisabled();
    });
  });
}

for (const viewport of [phone, wide]) {
  test.describe(`what the sheet is told at ${viewport.width} px`, () => {
    test.use({ viewport });

    test('a refused repository is worded, and stays picked', async () => {
      await start.answerStart('refused-repository');
      await repository.openSheet(jiraEpicPath);
      await repository.select().selectOption('acme-labs/api');

      await start.submit().click();

      await expect(
        start.sheet().locator('footer').getByRole('alert'),
      ).toHaveText(
        'The agent’s GitHub identity doesn’t cover that repository.',
      );
      await expect(repository.select()).toHaveValue('acme-labs/api');
    });

    test('a check the sheet doesn’t know shows what Mission Control says', async () => {
      await start.readiness('newer-checks');
      await repository.openSheet(jiraEpicPath);

      await expect(repository.row('quota')).toContainText(
        'The quota is nearly spent.',
      );
      await expect(repository.row('quota')).toContainText('Warning');
      await expect(repository.row('quota').getByRole('link')).toHaveCount(0);
      await expect(repository.row('branch-rules')).toContainText(
        'Branch rules',
      );
      await expect(repository.row('jira')).toContainText(
        'The agent can’t move tickets in this project.',
      );
      await expect(
        repository.row('jira').getByRole('link', { name: 'Jira settings' }),
      ).toHaveAttribute('href', '/settings/integrations/jira');
      await repository.select().selectOption('acme-labs/api');
      await expect(start.submit()).toBeEnabled();
    });
  });
}

test('the list stays when the next readiness answer fails', async () => {
  await repository.openSheet(jiraEpicPath);
  const held = await start.holdReadiness();
  await repository.select().selectOption('acme-labs/api');

  await held.fail();

  await expect(start.sheet().getByRole('alert')).toBeVisible();
  await expect(repository.select()).toHaveValue('acme-labs/api');
  await expect(start.submit()).toBeDisabled();
});

test('one list serves Prepare in chat and Start mission', async ({ page }) => {
  await objectives.scenario('populated');
  await start.readiness('empty-epic');
  await start.open(epicPath);
  await expect(prepare.repositorySelect()).toHaveCount(1);
  await expect(prepare.button()).toBeDisabled();
  await expect(start.submit()).toBeDisabled();

  await repository.select().selectOption('acme-labs/web');

  await expect(start.submit()).toBeEnabled();
  await prepare.button().click();
  await expect(page).toHaveURL(chatPath);
  await start.open(epicPath);
  await expect(repository.select()).toHaveValue('acme-labs/web');
  await start.submit().click();
  await expect(page).toHaveURL(chatPath);
  const { prepared, started } = await start.received();
  expect(prepared.at(-1)).toMatchObject({ repository: 'acme-labs/web' });
  expect(started.at(-1)).toMatchObject({
    repository: 'acme-labs/web',
    baseBranch: 'develop',
  });
});

for (const viewport of [wide, phone]) {
  for (const scheme of ['light', 'dark'] as const) {
    test(`the repository and Jira rows fit ${viewport.width} px in ${scheme}`, async ({
      page,
      baseURL,
    }, testInfo) => {
      await page
        .context()
        .addCookies([{ name: 'dash-mode', value: scheme, url: baseURL ?? '' }]);
      await page.setViewportSize(viewport);
      await start.readiness('newer-checks');

      await repository.openSheet(jiraEpicPath);

      await expect(page.locator('html')).toHaveAttribute('data-mode', scheme);
      const link = repository.row('jira').getByRole('link');
      await expect(link).toBeVisible();
      expect(await mission.horizontalOverflow()).toBeLessThanOrEqual(0);
      if (viewport.width === phone.width) {
        await TapTargets.expectTallEnough(repository.select());
        await TapTargets.expectTallEnough(link);
      }
      for (const check of ['github', 'jira']) {
        await repository.row(check).scrollIntoViewIfNeeded();
        await ScreenShot.attachWindow({
          page,
          name: `${check}-row-${viewport.width}-${scheme}.png`,
          testInfo,
        });
      }
    });
  }
}
