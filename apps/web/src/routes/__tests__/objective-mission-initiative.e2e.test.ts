import { expect, type Page, test } from '@playwright/test';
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

test('a finished epic is one collapsed line that opens, and the current epic is marked and open', async () => {
  await mission.setMission('initiative');
  await page.goto(initiativePath);

  const order = mission.region().getByRole('list', { name: 'Epic order' });
  const rows = order.locator('> li');
  await expect(rows).toHaveCount(7);

  const finished = order.locator('> li[data-state="done"]');
  await expect(finished).toHaveCount(2);
  await expect(finished.locator('details[open]')).toHaveCount(0);

  const done = finished.filter({ hasText: '1 of 1 done' });
  const detail = done.getByText('1 of 1 done');
  await expect(done).toHaveCount(1);
  await expect(detail).toBeHidden();

  const marker = done.locator('summary');
  const chevron = (): Promise<{ content: string; transform: string }> =>
    marker.evaluate((element) => {
      const style = getComputedStyle(element, '::before');
      return { content: style.content, transform: style.transform };
    });
  const closed = await chevron();
  expect(closed.content).not.toBe('none');
  expect(closed.transform).not.toBe('none');

  await done.locator('summary').click();
  const opened = await chevron();
  expect(opened.content).not.toBe('none');
  expect(opened.transform).not.toBe(closed.transform);
  await expect(done.locator('details')).toHaveJSProperty('open', true);
  await expect(detail).toBeVisible();

  const now = order.locator('> li[data-state="now"]');
  await expect(now).toHaveCount(1);
  await expect(now).toHaveAttribute('aria-current', 'step');
  await expect(now).toContainText('Now');
  await expect(now.locator('details')).toHaveCount(0);
  await expect(now.getByRole('list', { name: 'Waves' })).toBeVisible();
});

test('the current wave lists its tickets with their state', async () => {
  await mission.setMission('initiative');
  await page.goto(initiativePath);

  const tickets = mission
    .region()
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
  await expect(
    mission.region().getByRole('list', { name: 'Wave 2 tickets' }),
  ).toHaveCount(0);
});

for (const viewport of [desktop, phone]) {
  test(`at ${String(viewport.width)} px the initiative panel does not scroll sideways`, async () => {
    await mission.setMission('initiative');
    await page.setViewportSize(viewport);
    await page.goto(initiativePath);

    await expect(mission.region()).toBeVisible();
    expect(await mission.horizontalOverflow()).toBeLessThanOrEqual(0);
  });
}
