import { expect, type Locator, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { desktop, phone } from './support/layout/tap-targets.ts';
import { MissionPageDriver } from './support/objectives/mission/mission-page-driver.ts';
import { ObjectivesPageDriver } from './support/objectives/objectives-page-driver.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });
const initiativePath = '/objectives/PVT_launch?tab=mission';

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

  const region = mission.region();
  const waves = region.getByRole('list', { name: 'Waves' }).locator('> li');
  await expect(waves).toHaveCount(3);
  await expect(waves.nth(0)).toContainText('1 ticket');
  await expect(waves.nth(1)).toContainText('Now · 0 of 4');
  await expect(waves.nth(1)).toHaveAttribute('aria-current', 'step');
  await expect(waves.nth(2)).toContainText('Blocked · 0 of 1');

  const tickets = region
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
  const waves = region.getByRole('list', { name: 'Waves' }).locator('> li');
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
  await expect(region.getByRole('list', { name: 'Waves' })).toHaveCount(0);
  const { width, available } = await order.evaluate((element) => ({
    width: element.getBoundingClientRect().width,
    available: element.parentElement?.getBoundingClientRect().width ?? 0,
  }));
  expect(width).toBeCloseTo(available, 0);
});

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
    const waves = await mission
      .region()
      .getByRole('list', { name: 'Waves' })
      .boundingBox();
    const stacked = (waves?.y ?? 0) >= (order?.y ?? 0) + (order?.height ?? 0);
    const beside = (waves?.x ?? 0) >= (order?.x ?? 0) + (order?.width ?? 0);
    expect({ stacked, beside }).toEqual({
      stacked: viewport === phone,
      beside: viewport === desktop,
    });
  });
}
