import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { desktop, TapTargets } from './support/layout/tap-targets.ts';
import {
  MissionPageDriver,
  missionEpicPath as epicPath,
} from './support/objectives/mission/mission-page-driver.ts';
import { MissionStartDriver } from './support/objectives/mission/mission-start-driver.ts';
import { MissionPreparationDriver } from './support/objectives/mission/preparation/mission-preparation-driver.ts';
import { MissionTicketsDriver } from './support/objectives/mission/tickets/mission-tickets-driver.ts';
import { ObjectivesPageDriver } from './support/objectives/objectives-page-driver.ts';
import { ScreenShot } from './support/visual/screen-shot.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });
const chatPath = `/tasks/${MissionStartDriver.THREAD_ID}`;

test.describe.configure({ mode: 'serial' });

let page: Page;
let mission: MissionPageDriver;
let start: MissionStartDriver;
let objectives: ObjectivesPageDriver;
let tickets: MissionTicketsDriver;
let prepare: MissionPreparationDriver;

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
  prepare = new MissionPreparationDriver({ page, missionControl });
  await page.request.post(`${missionControl}/api/auth/__stub/reset`);
  await page.request.post(`${missionControl}/api/auth/__stub/sign-in`);
  await objectives.connectGithub();
  await objectives.scenario('populated');
  await start.seed();
});

test.beforeEach(async () => {
  await page.setViewportSize(desktop);
  await mission.setMission('none');
  await start.readiness('no-tickets');
  await start.answerStart('ok');
  await start.chat('none');
  await prepare.preparation('offered');
  await prepare.answerPrepare('ok');
  await prepare.workspaces('one-workspace');
});

for (const { readiness, pill, row } of [
  { readiness: 'no-tickets', pill: 'Blocked', row: 'a blocked ticket row' },
  { readiness: 'empty-epic', pill: 'Warning', row: 'a ticket warning' },
] as const) {
  test(`${row} offers Prepare in chat beside the tracker link`, async () => {
    await start.readiness(readiness);

    await start.open(epicPath);

    await expect(start.ticketRow()).toContainText(pill);
    await expect(prepare.button()).toBeEnabled();
    await expect(prepare.trackerLink()).toBeVisible();
    await expect(prepare.repositorySelect()).toHaveCount(0);
  });
}

for (const { outcome, chat } of [
  { outcome: 'ok', chat: 'the chat it started' },
  { outcome: 'open', chat: 'the preparation chat already open' },
] as const) {
  test(`pressing Prepare in chat opens ${chat}`, async () => {
    await prepare.answerPrepare(outcome);
    await start.open(epicPath);

    await prepare.button().click();

    await expect(page).toHaveURL(new RegExp(`${chatPath}$`, 'u'));
    const { prepared, started } = await start.received();
    expect(prepared.at(-1)).toEqual({
      agentId: MissionStartDriver.GOODIE_ID,
      benchId: MissionStartDriver.BENCH_ID,
    });
    expect(started).toEqual([]);
  });
}

test('the local network switch goes with the preparation chat', async () => {
  await start.open(epicPath);
  await start.localNetworkSwitch().click();

  await prepare.button().click();

  await expect(page).toHaveURL(new RegExp(`${chatPath}$`, 'u'));
  expect((await start.received()).prepared.at(-1)).toMatchObject({
    network: 'local',
  });
});

test('a bench too full for the mission can still prepare', async () => {
  await start.readiness('full-bench-no-tickets');

  await start.open(epicPath);

  await expect(start.benchRow()).toContainText('Blocked');
  await expect(start.submit()).toBeDisabled();
  await expect(prepare.button()).toBeEnabled();
});

test('Prepare in chat is disabled while the checks run', async () => {
  await start.open(epicPath);
  await expect(prepare.button()).toBeEnabled();
  const release = await prepare.hold('readiness');

  await tickets.publishSynced();

  await expect(prepare.button()).toBeDisabled();
  await release();
  await expect(prepare.button()).toBeEnabled();
});

test('Prepare in chat is disabled when Mission Control says a chat can’t run', async () => {
  await prepare.preparation('unavailable');

  await start.open(epicPath);

  await expect(prepare.button()).toBeDisabled();
});

test('a picked repository enables Prepare in chat, is posted and is restored after a reload', async () => {
  await prepare.preparation('no-repository');
  await start.open(epicPath);
  await expect(prepare.button()).toBeDisabled();
  const repository = await prepare.pickRepository();
  await expect(prepare.button()).toBeEnabled();
  await page.reload();
  await start.trigger().click();

  await expect(prepare.repositorySelect()).toHaveValue(repository);
  await prepare.button().click();
  await expect(page).toHaveURL(new RegExp(`${chatPath}$`, 'u'));
  expect((await start.received()).prepared.at(-1)).toMatchObject({
    repository,
  });
});

test('with no active workspace a repository can be picked and posted, and none is restored', async () => {
  await prepare.workspaces('no-active-workspace');
  await prepare.preparation('no-repository');
  await start.open(epicPath);
  await prepare.pickRepository();
  await expect(prepare.button()).toBeEnabled();

  await page.reload();
  await start.trigger().click();

  await expect(prepare.repositorySelect()).toHaveValue('');
  await expect(prepare.button()).toBeDisabled();
  const repository = await prepare.pickRepository();
  await prepare.button().click();
  await expect(page).toHaveURL(new RegExp(`${chatPath}$`, 'u'));
  expect((await start.received()).prepared.at(-1)).toMatchObject({
    repository,
  });
});

test('Enter in a field of the sheet posts no preparation', async () => {
  await start.readiness('empty-epic');
  await start.answerStart('refused');
  const before = (await start.received()).prepared.length;
  await start.open(epicPath);
  await start.sheet().getByText('Run settings').click();
  const posts = prepare.recordPosts();

  for (const field of [
    start.sheet().getByLabel('Base branch'),
    start.sheet().getByLabel('Tickets in flight'),
  ]) {
    await expect(start.submit()).toBeEnabled();
    const refused = page.waitForResponse((response) =>
      response.url().includes('startMission'),
    );
    await field.press('Enter');
    await refused;
  }
  await start
    .sheet()
    .getByRole('textbox', { name: 'Trusted reviewers' })
    .press('Enter');
  await expect(start.submit()).toBeEnabled();

  expect(posts.names).not.toContain('prepareMission');
  expect((await start.received()).prepared).toHaveLength(before);
  posts.stop();
});

test('Enter on the repository list submits neither form', async () => {
  await start.readiness('empty-epic');
  await prepare.preparation('no-repository');
  await start.open(epicPath);
  await prepare.pickRepository();
  await expect(prepare.button()).toBeEnabled();
  await expect(start.submit()).toBeEnabled();
  const submits = await prepare.countSubmits();

  await prepare.repositorySelect().press('Enter');

  expect(await submits()).toBe(0);
});

for (const key of ['Enter', 'Space']) {
  test(`${key} on the Prepare in chat button opens the chat`, async () => {
    await start.open(epicPath);
    await expect(prepare.button()).toBeEnabled();

    await prepare.button().press(key);

    await expect(page).toHaveURL(new RegExp(`${chatPath}$`, 'u'));
  });
}

for (const { pressed, action } of [
  { pressed: 'Prepare in chat', action: 'prepareMission' },
  { pressed: 'Start mission', action: 'startMission' },
] as const) {
  test(`while ${pressed} is sending, neither button can be pressed`, async () => {
    await start.readiness('empty-epic');
    await start.open(epicPath);
    await expect(start.submit()).toBeEnabled();
    const posts = prepare.recordPosts();
    const release = await prepare.hold(action);

    await (
      action === 'startMission' ? start.submit() : prepare.button()
    ).click();

    await expect(prepare.button()).toBeDisabled();
    await expect(start.submit()).toBeDisabled();
    await release();
    await expect(page).toHaveURL(new RegExp(`${chatPath}$`, 'u'));
    expect(posts.names).toEqual([action]);
    posts.stop();
  });
}

test('a refusal shows in the sheet’s footer and the checks run again', async () => {
  await start.answerStart('refused');
  await prepare.answerPrepare('refused');
  await start.readiness('empty-epic');
  await start.open(epicPath);
  await start.submit().click();
  await expect(
    start.sheet().locator('footer').getByRole('alert'),
  ).toBeVisible();
  await expect(prepare.button()).toBeEnabled();
  const { asks, stop } = tickets.recordAsks();

  await prepare.button().click();

  await expect(start.sheet().locator('footer').getByRole('alert')).toHaveText(
    'GitHub refused the agent’s identity.',
  );
  await expect.poll(() => asks.readiness).toBe(1);
  stop();
});

for (const { preparation, server } of [
  { preparation: 'helps-only', server: 'says only that a chat would help' },
  { preparation: 'absent', server: 'says nothing of preparing' },
] as const) {
  test(`there is no button when Mission Control ${server}`, async () => {
    await prepare.preparation(preparation);

    await start.open(epicPath);

    await expect(start.ticketRow()).toContainText('Blocked');
    await expect(prepare.trackerLink()).toBeVisible();
    await expect(prepare.button()).toHaveCount(0);
  });
}

test('there is no button for Jira work', async () => {
  await objectives.scenario('with-jira');

  await start.open('/objectives/10011');

  await expect(start.ticketRow()).toContainText('Blocked');
  await expect(prepare.button()).toHaveCount(0);
  await objectives.scenario('populated');
});

for (const viewport of [
  { name: 'desktop', size: desktop },
  { name: 'narrow phone', size: { width: 375, height: 667 } },
]) {
  for (const scheme of ['light', 'dark'] as const) {
    test(`the ticket row with a repository list fits ${viewport.name} width in ${scheme}`, async ({
      baseURL,
    }, testInfo) => {
      await page
        .context()
        .addCookies([{ name: 'dash-mode', value: scheme, url: baseURL ?? '' }]);
      await page.setViewportSize(viewport.size);
      await prepare.preparation('no-repository');

      await start.open(epicPath);

      await expect(page.locator('html')).toHaveAttribute('data-mode', scheme);
      await expect(prepare.button()).toBeVisible();
      await tickets.settled();
      await start.ticketRow().scrollIntoViewIfNeeded();
      expect(await mission.horizontalOverflow()).toBeLessThanOrEqual(0);
      const row = await start.ticketRow().boundingBox();
      for (const control of [
        prepare.repositorySelect(),
        prepare.trackerLink(),
        prepare.button(),
      ]) {
        const box = await control.boundingBox();
        expect(box?.x ?? 0).toBeGreaterThanOrEqual(row?.x ?? 0);
        expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(
          (row?.x ?? 0) + (row?.width ?? 0),
        );
        if (viewport.size.width < desktop.width) {
          await TapTargets.expectTallEnough(control);
        }
      }
      await prepare.expectListAbovePill();
      if (viewport.size.width >= desktop.width) {
        await prepare.expectButtonOnPillLine();
      }
      await ScreenShot.attachWindow({
        page,
        name: `prepare-row-${viewport.size.width}-${scheme}.png`,
        testInfo,
      });
    });
  }
}
