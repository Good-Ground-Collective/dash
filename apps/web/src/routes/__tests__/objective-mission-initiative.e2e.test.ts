import { expect, type Locator, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { desktop, phone } from './support/layout/tap-targets.ts';
import {
  MissionPageDriver,
  missionEpicPath,
} from './support/objectives/mission/mission-page-driver.ts';
import { ObjectivesPageDriver } from './support/objectives/objectives-page-driver.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });
const initiativePath = '/objectives/PVT_launch?tab=mission';

test.describe.configure({ mode: 'serial' });

let page: Page;
let mission: MissionPageDriver;
let missionControl: string;

test.beforeAll(async ({ browser, baseURL }, testInfo) => {
  ({ missionControlUrl: missionControl } = projectSettingsSchema.parse(
    testInfo.project.metadata,
  ));
  const context = await browser.newContext({ baseURL: baseURL ?? '' });
  page = await context.newPage();
  mission = new MissionPageDriver({ page, missionControl });
  const objectives = new ObjectivesPageDriver({ page, missionControl });
  await page.request.post(`${missionControl}/api/auth/__stub/reset`);
  await page.request.post(`${missionControl}/api/auth/__stub/sign-in`);
  await objectives.connectGithub();
  await objectives.scenario('populated');
  await mission.setQuestions('empty');
});

test('Waiting on you is the first section and says why each ticket waits', async () => {
  await mission.setMission('initiative');
  await page.goto(initiativePath);

  const region = mission.region();
  const callout = region.locator('[data-part="waiting-on-you"]');
  await expect(callout).toContainText('#105');
  await expect(callout).toContainText('Name for the recovery screen');
  await expect(
    callout.getByRole('list', { name: 'Why #105 waits' }).getByRole('listitem'),
  ).toHaveText([
    'Approve the merge',
    'Review bot usage limit, resets 07:00 UTC',
    'Approve the merge',
  ]);

  const above = await callout.boundingBox();
  const order = await region
    .getByRole('list', { name: 'Epic order' })
    .boundingBox();
  const buckets = await region
    .getByRole('list', { name: 'Tickets by state' })
    .boundingBox();
  expect(above?.y ?? 0).toBeLessThan(order?.y ?? 0);
  expect(above?.y ?? 0).toBeLessThan(buckets?.y ?? 0);
});

test('epic order is numbered, with finished epics dimmed and the current one raised with its wave', async () => {
  await mission.setMission('initiative');
  await page.goto(initiativePath);

  const order = mission.region().getByRole('list', { name: 'Epic order' });
  const rows = order.locator('> li');
  await expect(rows).toHaveCount(7);
  await expect(rows.locator('> [aria-hidden]')).toHaveText([
    '1',
    '2',
    '3',
    '4',
    '5',
    '6',
    '7',
  ]);

  const finished = order.locator('> li[data-state="done"]');
  await expect(finished).toHaveCount(2);
  const done = finished.filter({ hasText: '1 of 1 done' });
  await expect(done).toHaveCount(1);
  await expect(done.getByRole('link')).toBeVisible();

  const now = order.locator('> li[data-state="now"]');
  await expect(now).toHaveCount(1);
  await expect(now).toHaveAttribute('aria-current', 'step');
  await expect(now).toContainText('Now · Wave 1 of 2');
  const colorOf = (row: Locator): Promise<string> =>
    row.evaluate((element) => getComputedStyle(element).color);
  expect(await colorOf(finished.first())).not.toBe(await colorOf(now));
});

test('beside epic order, the current epic’s waves list every ticket under a Done group and the open waves', async () => {
  await mission.setMission('initiative');
  await page.goto(initiativePath);

  const waves = mission.waves().locator('> li');
  await expect(waves).toHaveCount(3);
  await expect(waves.nth(0)).toContainText('1 ticket');
  await expect(waves.nth(1)).toContainText('Now · 0 of 4');
  await expect(waves.nth(1)).toHaveAttribute('aria-current', 'step');
  await expect(waves.nth(2)).toContainText('Blocked · 0 of 1');

  const tickets = mission
    .sidebar()
    .getByRole('list', { name: 'Wave 1 tickets' })
    .getByRole('listitem');
  await expect(tickets).toHaveCount(4);
  const states = new Map([
    ['#107', 'Building'],
    ['#104', 'In review'],
    ['#108', 'Waiting on a dependency'],
    ['#105', 'Waiting on you'],
  ]);
  for (const [reference, label] of states) {
    await expect(tickets.filter({ hasText: reference })).toContainText(label);
  }
});

test('planned waves keep finished tickets in their wave, numbered from 1 within the epic', async () => {
  await mission.setMission('initiative-planned');
  await page.goto(initiativePath);

  const region = mission.region();
  await expect(region.getByRole('list', { name: 'Epic order' })).toContainText(
    'Now · Wave 2 of 3',
  );
  const waves = mission.waves().locator('> li');
  await expect(waves).toHaveCount(3);
  await expect(waves.nth(0)).toContainText('Done · 1 of 1');
  await expect(waves.nth(0)).toContainText('#100');
  await expect(waves.nth(1)).toHaveAttribute('aria-current', 'step');
});

test('with no epic in flight, epic order spans the mission body', async () => {
  await mission.setMission('initiative-between');
  await page.setViewportSize(desktop);
  await page.goto(initiativePath);

  const region = mission.region();
  const order = region.getByRole('region', { name: 'Epic order' });
  await expect(order).toBeVisible();
  await expect(mission.waves()).toHaveCount(0);
  const { width, available } = await order.evaluate((element) => {
    const body = element.parentElement;
    if (body === null) throw new Error('The epic order has no mission body.');
    const { paddingLeft, paddingRight } = getComputedStyle(body);
    return {
      width: element.getBoundingClientRect().width,
      available:
        body.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight),
    };
  });
  expect(width).toBeCloseTo(available, 0);
});

test('a covered epic shows its own tickets and waves of the initiative mission, naming it', async () => {
  await mission.setMission('initiative-planned');
  await page.goto('/objectives/E_billing?tab=mission');

  const region = mission.region();
  await expect(
    region.getByRole('link', { name: 'Public launch' }),
  ).toHaveAttribute('href', '/objectives/PVT_launch');
  await expect(region.getByRole('list', { name: 'Epic order' })).toHaveCount(0);
  const waves = mission.waves().locator('> li');
  await expect(waves).toHaveCount(1);
  await expect(waves).toContainText('Wave 1');
  await expect(waves).toContainText('#110');
  await expect(region).not.toContainText('#107');
});

test('stopping from a covered epic says it stops the whole initiative mission', async () => {
  await mission.setMission('initiative');
  await page.goto(missionEpicPath);
  const region = mission.region();
  const warning = 'stops the mission for the whole initiative Public launch';

  await region.locator('summary', { hasText: 'Stop mission' }).click();
  await expect(region).toContainText(warning);
  await region.getByRole('button', { name: 'Ask it to stop' }).click();
  await expect(region.getByRole('status')).toHaveText('Stop requested');
});

test('a covered epic’s header Stop for the initiative’s chat says the same', async () => {
  await mission.setMission('initiative');
  await mission.setChat('running', 'PVT_launch');
  await page.goto(missionEpicPath);
  const controls = mission.headerControls();

  await controls.locator('summary', { hasText: 'Stop' }).click();
  await expect(controls).toContainText(
    'stops the mission for the whole initiative Public launch',
  );
  await expect(page.getByRole('button', { name: 'Start mission' })).toHaveCount(
    0,
  );
  await mission.setChat('none');
});

test('an epic standing alone shows its own mission', async () => {
  const objectives = new ObjectivesPageDriver({ page, missionControl });
  await objectives.scenario('with-jira');
  await mission.setMission('standalone');
  await page.goto('/objectives/10012?tab=mission');

  const region = mission.region();
  await expect(region).toContainText('Epic DL-12 Standalone epic');
  await expect(mission.waves()).toContainText('DL-24');
  await expect(region).not.toContainText('Part of');
  await objectives.scenario('populated');
});

for (const viewport of [desktop, phone]) {
  test(`at ${String(viewport.width)} px a covered epic’s panel and Stop fit`, async () => {
    await mission.setMission('initiative');
    await page.setViewportSize(viewport);
    await page.goto(missionEpicPath);

    await mission
      .region()
      .locator('summary', { hasText: 'Stop mission' })
      .click();
    expect(await mission.horizontalOverflow()).toBeLessThanOrEqual(0);
  });
}

for (const viewport of [desktop, phone]) {
  test(`at ${String(viewport.width)} px the initiative panel does not scroll sideways`, async () => {
    await mission.setMission('initiative');
    await page.setViewportSize(viewport);
    await page.goto(initiativePath);

    await expect(mission.region()).toBeVisible();
    expect(await mission.horizontalOverflow()).toBeLessThanOrEqual(0);

    const order = await mission
      .region()
      .getByRole('list', { name: 'Epic order' })
      .boundingBox();
    const waves = await mission.waves().boundingBox();
    const stacked = (order?.y ?? 0) >= (waves?.y ?? 0) + (waves?.height ?? 0);
    const beside = (waves?.x ?? 0) >= (order?.x ?? 0) + (order?.width ?? 0);
    expect({ stacked, beside }).toEqual({
      stacked: viewport === phone,
      beside: viewport === desktop,
    });
  });
}
