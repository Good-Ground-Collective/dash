import { expect, type Locator, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { desktop, phone, TapTargets } from './support/layout/tap-targets.ts';
import {
  MissionPageDriver,
  missionEpicPath as epicPath,
} from './support/objectives/mission/mission-page-driver.ts';
import { MissionStartDriver } from './support/objectives/mission/mission-start-driver.ts';
import { ObjectivesPageDriver } from './support/objectives/objectives-page-driver.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

test.describe.configure({ mode: 'serial' });

let page: Page;
let missionControl: string;
let mission: MissionPageDriver;
let start: MissionStartDriver;

test.beforeAll(async ({ browser, baseURL }, testInfo) => {
  ({ missionControlUrl: missionControl } = projectSettingsSchema.parse(
    testInfo.project.metadata,
  ));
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

test('Start mission shows on an initiative and an epic with no open mission', async () => {
  for (const path of ['/objectives/PVT_launch', epicPath]) {
    await page.goto(path);
    await expect(start.trigger()).toBeVisible();
  }
});

test('Start mission shows again once the objective’s mission chat has ended', async () => {
  for (const { id, path } of [
    { id: 'PVT_launch', path: '/objectives/PVT_launch' },
    { id: 'E_passkeys', path: epicPath },
  ]) {
    await start.chat('running', id);
    await page.goto(path);
    await expect(
      page.getByRole('navigation', { name: 'Objective' }),
    ).toBeVisible();
    await expect(start.trigger()).toHaveCount(0);

    await start.chat('ended', id);
    await page.goto(path);
    await expect(start.trigger()).toBeVisible();
  }
});

test('Start mission is hidden under the objective’s own live run until a stop reaches it', async () => {
  for (const { scenario, id, path } of [
    { scenario: 'running', id: 'E_passkeys', path: epicPath },
    {
      scenario: 'initiative',
      id: 'PVT_launch',
      path: '/objectives/PVT_launch',
    },
  ] as const) {
    await mission.setMission(scenario);
    await page.goto(path);
    await expect(
      page.getByRole('navigation', { name: 'Objective' }),
    ).toBeVisible();
    await expect(start.trigger()).toHaveCount(0);

    await start.stopMission(id);
    await page.goto(path);
    await expect(start.trigger()).toBeVisible();
  }
});

test('Start mission shows on an epic whose initiative mission was handed a stop', async () => {
  await mission.setMission('initiative');
  await start.stopMission('PVT_launch');
  await page.goto(epicPath);
  await expect(start.trigger()).toBeVisible();
});

test('Start mission is hidden when done, under an initiative’s open chat and under a running initiative mission', async () => {
  await start.chat('running', 'PVT_launch');
  await page.goto(epicPath);
  await expect(
    page.getByRole('navigation', { name: 'Objective' }),
  ).toBeVisible();
  await expect(start.trigger()).toHaveCount(0);

  await mission.setMission('initiative');
  for (const state of ['none', 'ended'] as const) {
    await start.chat(state, 'PVT_launch');
    await page.goto(epicPath);
    await expect(
      page.getByRole('navigation', { name: 'Objective' }),
    ).toBeVisible();
    await expect(start.trigger()).toHaveCount(0);
  }
  await start.chat('none');

  await mission.setMission('none');
  await page.goto('/objectives/PVT_beta');
  await expect(
    page.getByRole('navigation', { name: 'Objective' }),
  ).toBeVisible();
  await expect(start.trigger()).toHaveCount(0);
});

test('picking an agent prefills the run settings, and archived agents are not offered', async () => {
  const sheet = await start.open(epicPath);

  await expect(sheet.getByRole('radio')).toHaveCount(2);
  await expect(sheet).toContainText('goodie-coding-agent[bot]');
  await expect(sheet).not.toContainText('Retired');
  await expect(sheet.locator('details')).not.toHaveAttribute('open');

  await expect(start.benchSelect()).toHaveValue(MissionStartDriver.BENCH_ID);
  await sheet.getByText('Run settings').click();
  await expect(sheet.locator('details').getByLabel('Bench')).toHaveCount(0);
  await expect(sheet.getByLabel('Bench')).toHaveCount(1);
  await expect(
    sheet.getByLabel('Claude token').locator('option:checked'),
  ).toHaveText('Eighty (pinned)');
  await expect(
    sheet.getByRole('list', { name: 'Trusted reviewers' }),
  ).toContainText('ada-dev');
  await expect(sheet.getByLabel('Base branch')).toHaveValue('trunk');
  await expect(sheet.getByLabel('Tickets in flight')).toHaveValue('3');

  await sheet.getByRole('radio', { name: /Triage/u }).check();
  await expect(sheet.getByLabel('Claude token')).toHaveValue('');

  await page.goto('/objectives/PVT_launch');
  await start.trigger().click();
  await start.sheet().getByText('Run settings').click();
  await expect(start.sheet().getByLabel('Base branch')).toHaveValue('main');
});

test('readiness is asked again when the tickets in flight change', async () => {
  const sheet = await start.open(epicPath);
  await expect(start.submit()).toBeEnabled();
  await sheet.getByText('Run settings').click();

  await sheet.getByLabel('Tickets in flight').fill('2');

  await expect
    .poll(async () => (await start.received()).asked.at(-1)?.ticketsInFlight)
    .toBe('2');
  await sheet.getByLabel('Tickets in flight').fill('');
  await expect(start.submit()).toBeDisabled();
});

test('a failing check disables Start and links to the setting that fixes it', async () => {
  await start.readiness('failing');
  const sheet = await start.open(epicPath);

  const row = sheet.locator('[data-check="github"]');
  await expect(row).toContainText('Blocked');
  await expect(
    row.getByRole('link', { name: 'Agent settings' }),
  ).toHaveAttribute('href', `/settings/agents/${MissionStartDriver.GOODIE_ID}`);
  await expect(sheet.locator('[data-check] a')).toHaveCount(1);
  await expect(start.submit()).toBeDisabled();
});

test('a warning shows its reset time and leaves Start enabled', async () => {
  await start.readiness('warning');
  const sheet = await start.open(epicPath);

  const row = sheet.locator('[data-check="claude"]');
  await expect(row).toContainText('Warning');
  await expect(row).toContainText(/resets \d{1,2}:\d{2}/u);
  await expect(row.getByRole('link')).toHaveCount(0);
  await expect(start.submit()).toBeEnabled();
});

test('several reviewers are added and removed as chips, with at least one required, and start redirects to the chat', async () => {
  const sheet = await start.open(epicPath);
  await sheet.getByText('Run settings').click();
  const field = sheet.getByRole('textbox', { name: 'Trusted reviewers' });

  await sheet.getByRole('button', { name: 'Remove ada-dev' }).click();
  await expect(start.submit()).toBeDisabled();
  await expect(sheet).toContainText('At least one reviewer is required');

  await field.fill('not a login');
  await field.press('Enter');
  await expect(sheet).toContainText('Not a GitHub login');
  for (const login of ['coderabbitai[bot]', 'grace']) {
    await field.fill(login);
    await field.press('Enter');
  }
  await expect(
    sheet.getByRole('list', { name: 'Trusted reviewers' }).locator('li'),
  ).toHaveCount(2);

  await start.submit().click();

  await expect(page).toHaveURL(`/tasks/${MissionStartDriver.THREAD_ID}`);
  expect((await start.received()).started.at(-1)).toMatchObject({
    agentId: MissionStartDriver.GOODIE_ID,
    benchId: MissionStartDriver.BENCH_ID,
    trustedLogins: ['coderabbitai[bot]', 'grace'],
    baseBranch: 'trunk',
    ticketsInFlight: 3,
  });
});

test('a mission already running redirects to its chat', async () => {
  await start.answerStart('running');
  await start.open(epicPath);

  await start.submit().click();

  await expect(page).toHaveURL(`/tasks/${MissionStartDriver.THREAD_ID}`);
});

test('any other refusal shows in the sheet', async () => {
  await start.answerStart('refused');
  const sheet = await start.open(epicPath);

  await start.submit().click();

  await expect(sheet.getByRole('alert')).toContainText('slots');
  await expect(page).toHaveURL(epicPath);

  await sheet.getByRole('button', { name: 'Cancel' }).click();
  await start.trigger().click();
  await expect(start.sheet()).toBeVisible();
  await expect(start.sheet()).not.toContainText('slots');
});

for (const viewport of [
  { name: 'desktop', size: desktop },
  { name: 'phone', size: phone },
]) {
  for (const scheme of ['light', 'dark'] as const) {
    test(`the sheet fits ${viewport.name} width in ${scheme}`, async ({
      baseURL,
    }, testInfo) => {
      await start.readiness('failing');
      await page
        .context()
        .addCookies([{ name: 'dash-mode', value: scheme, url: baseURL ?? '' }]);
      await page.setViewportSize(viewport.size);
      const sheet = await start.open(epicPath);
      await expect(page.locator('html')).toHaveAttribute('data-mode', scheme);
      await sheet.getByText('Run settings').click();
      await expect(sheet.locator('[data-check]')).toHaveCount(5);

      const box = await sheet.boundingBox();
      expect(box?.width).toBe(
        viewport.name === 'phone' ? viewport.size.width : 560,
      );
      expect(await mission.horizontalOverflow()).toBeLessThanOrEqual(0);
      const targets: Locator[] = [
        start.submit(),
        sheet.getByRole('button', { name: 'Cancel' }),
        sheet.getByRole('button', { name: 'Remove ada-dev' }),
      ];
      for (const target of targets) await TapTargets.expectTallEnough(target);
      await testInfo.attach(`sheet-${viewport.name}-${scheme}.png`, {
        body: await page.screenshot(),
        contentType: 'image/png',
      });

      await sheet.getByRole('button', { name: 'Cancel' }).click();
      await expect(start.sheet()).toHaveCount(0);
    });
  }
}
