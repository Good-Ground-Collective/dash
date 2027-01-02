import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { desktop } from './support/layout/tap-targets.ts';
import { jiraConnectionId } from './support/objectives/objectives-items.ts';
import { MissionPageDriver } from './support/objectives/mission/mission-page-driver.ts';
import { MissionStartDriver } from './support/objectives/mission/mission-start-driver.ts';
import { ObjectivesPageDriver } from './support/objectives/objectives-page-driver.ts';
import { MissionTicketsDriver } from './support/objectives/mission/tickets/mission-tickets-driver.ts';
import { ScreenShot } from './support/visual/screen-shot.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });
const syncPath = '/objectives/E_passkeys/sync';

test.describe.configure({ mode: 'serial' });

let page: Page;
let mission: MissionPageDriver;
let start: MissionStartDriver;
let objectives: ObjectivesPageDriver;
let tickets: MissionTicketsDriver;

test.beforeAll(async ({ browser, baseURL }, testInfo) => {
  const { missionControlUrl: missionControl } = projectSettingsSchema.parse(
    testInfo.project.metadata,
  );
  const context = await browser.newContext({ baseURL: baseURL ?? '' });
  page = await context.newPage();
  mission = new MissionPageDriver({ page, missionControl });
  start = new MissionStartDriver({ page, missionControl });
  objectives = new ObjectivesPageDriver({ page, missionControl });
  tickets = new MissionTicketsDriver({ page, missionControl });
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
  await tickets.answerSync('accepted');
});

for (const { readiness, pill, row } of [
  { readiness: 'no-tickets', pill: 'Blocked', row: 'a blocked ticket row' },
  {
    readiness: 'empty-epic',
    pill: 'Warning',
    row: 'a ticket warning that preparing would help',
  },
] as const) {
  test(`a sheet opened on ${row} asks for one sync and shows Ready once synced`, async () => {
    await start.readiness(readiness);
    const heard = await tickets.syncsFromHere();
    const { asks, stop } = tickets.recordAsks();
    await tickets.openSheet();

    await expect(start.ticketRow()).toContainText(pill);
    await expect.poll(heard).toEqual([syncPath]);

    await tickets.publishSynced();
    await tickets.answeredTimes(2, asks);
    await tickets.publishSynced();
    await tickets.answeredTimes(3, asks);
    await start.readiness('ready');
    await tickets.publishSynced();

    await expect(start.ticketRow()).toContainText('Ready');
    expect(asks.sync).toBe(1);
    expect(await heard()).toEqual([syncPath]);
    stop();
  });
}

test('a sync refused by the cooldown shows no error, and the sheet still updates once synced', async () => {
  await start.readiness('no-tickets');
  await tickets.answerSync('cooldown');
  const refused = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      response.url().endsWith(syncPath),
  );
  await tickets.openSheet();
  expect((await refused).status()).toBe(429);

  await start.readiness('ready');
  await tickets.publishSynced();

  await expect(start.ticketRow()).toContainText('Ready');
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('a ready ticket row isn’t checked again on a sync, and the host switch stays on', async () => {
  await start.readiness('host');
  const { asks, stop } = tickets.recordAsks();
  await tickets.openSheet();
  await start.hostSwitch().click();
  await expect(start.hostSwitch()).toBeChecked();

  await tickets.publishSyncedAndSettle();

  expect(asks).toEqual({ readiness: 1, sync: 0 });
  await expect(start.hostSwitch()).toBeChecked();
  stop();
});

test('a Jira ticket row that only warns about unsynced dependencies asks for no sync', async () => {
  await objectives.scenario('with-jira');
  await start.readiness('unsynced-dependencies');
  const { asks, stop } = tickets.recordAsks();
  await tickets.openSheet('/objectives/10011');
  await expect(start.ticketRow()).toContainText('Warning');

  await tickets.publishSyncedAndSettle(jiraConnectionId);

  expect(asks).toEqual({ readiness: 1, sync: 0 });
  stop();
  await objectives.scenario('populated');
});

test('a sync of another connection doesn’t check an unready sheet again', async () => {
  await start.readiness('no-tickets');
  const { asks, stop } = tickets.recordAsks();
  await tickets.openSheet();
  await expect(start.ticketRow()).toContainText('Blocked');
  await start.readiness('ready');

  await tickets.publishSyncedAndSettle(jiraConnectionId);

  expect(asks.readiness).toBe(1);
  await expect(start.ticketRow()).toContainText('Blocked');

  await tickets.publishSynced();

  await expect(start.ticketRow()).toContainText('Ready');
  expect(asks.readiness).toBe(2);
  stop();
});

for (const viewport of [
  { name: 'desktop', size: desktop },
  { name: 'narrow phone', size: { width: 375, height: 667 } },
]) {
  for (const scheme of ['light', 'dark'] as const) {
    test(`the ticket row goes from Blocked to Ready at ${viewport.name} width in ${scheme}`, async ({
      baseURL,
    }, testInfo) => {
      await page
        .context()
        .addCookies([{ name: 'dash-mode', value: scheme, url: baseURL ?? '' }]);
      await page.setViewportSize(viewport.size);
      await start.readiness('no-tickets');
      await tickets.openSheet();
      await expect(page.locator('html')).toHaveAttribute('data-mode', scheme);

      for (const pill of ['Blocked', 'Ready'] as const) {
        if (pill === 'Ready') {
          await start.readiness('ready');
          await tickets.publishSynced();
        }
        await expect(start.ticketRow()).toContainText(pill);
        await tickets.settled();
        await start.ticketRow().scrollIntoViewIfNeeded();
        expect(await mission.horizontalOverflow()).toBeLessThanOrEqual(0);
        await ScreenShot.attachWindow({
          page,
          name: `ticket-row-${pill.toLowerCase()}-${viewport.size.width}-${scheme}.png`,
          testInfo,
        });
      }
    });
  }
}
