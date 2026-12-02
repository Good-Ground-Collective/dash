import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { BriefingDriver } from './support/live/briefings/briefing-driver.ts';
import { HomeLayout } from './support/objectives/home-layout.ts';
import { ObjectivesPageDriver } from './support/objectives/objectives-page-driver.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

test.describe.configure({ mode: 'serial' });

let page: Page;
let missionControl = '';
let events: BriefingDriver;
let objectives: ObjectivesPageDriver;

test.beforeAll(async ({ browser, baseURL }, testInfo) => {
  missionControl = projectSettingsSchema.parse(
    testInfo.project.metadata,
  ).missionControlUrl;
  const context = await browser.newContext({ baseURL: baseURL ?? '' });
  page = await context.newPage();
  objectives = new ObjectivesPageDriver({ page, missionControl });
  events = new BriefingDriver({ page, missionControl });
  await page.request.post(`${missionControl}/api/auth/__stub/reset`);
  await page.request.post(`${missionControl}/api/auth/__stub/sign-in`);
});

test('the nav opens Objectives, and it is the current page', async () => {
  await page.goto('/');
  const nav = page.getByRole('navigation', { name: 'Primary' });
  await nav.getByRole('link', { name: 'Objectives' }).click();

  await expect(page).toHaveURL(/\/objectives$/u);
  await expect(nav.getByRole('link', { name: 'Objectives' })).toHaveAttribute(
    'aria-current',
    'page',
  );
});

test('without GitHub, the page points to Connect GitHub and has no sync line', async () => {
  await objectives.open();

  await expect(objectives.main()).toContainText(
    'Connect GitHub to see your objectives',
  );
  await expect(
    objectives.main().getByRole('link', { name: 'Connect GitHub' }),
  ).toHaveAttribute('href', '/setup/github');
  await expect(
    objectives.main().getByRole('button', { name: /synced/u }),
  ).toHaveCount(0);
});

test('while the first read runs, the page says so and the connection has not synced', async () => {
  await objectives.connectGithub();
  await objectives.scenario('first-sync');
  await objectives.open();

  await expect(objectives.main().getByRole('status')).toContainText(
    'Reading your Projects for the first time',
  );
  await expect(objectives.syncLine()).toContainText('GitHub · not synced yet');
});

test('every followed initiative lists with source, progress, target date and a link out, epics collapsed', async () => {
  await objectives.scenario('populated');
  await objectives.open();

  await expect(objectives.initiativeTitles()).toHaveText([
    /^Public launch/u,
    /^Docs refresh/u,
  ]);
  const launch = objectives.main().locator('[data-objective="PVT_launch"]');
  const link = launch.getByRole('link', { name: /^Public launch/u });
  await expect(link).toHaveAttribute(
    'href',
    'https://github.com/orgs/acme-labs/projects/1',
  );
  await expect(link).toContainText('(opens GitHub)');
  await expect(launch).toContainText('1 done, 2 open');
  await expect(launch).toContainText('Due 18 Dec');

  const epics = objectives.epics('Public launch');
  await expect(epics.getByRole('listitem')).toHaveCount(3);
  await expect(objectives.epicToggle('Sign-in with passkeys')).toHaveAttribute(
    'aria-expanded',
    'false',
  );
  await expect(page.getByRole('list', { name: /^Tasks in/u })).toHaveCount(0);

  await objectives.epicToggle('Sign-in with passkeys').click();
  const tasks = page
    .getByRole('list', { name: 'Tasks in Sign-in with passkeys' })
    .getByRole('listitem');
  await expect(tasks).toHaveCount(3);
  await expect(tasks.nth(0)).toContainText('Rate-limit sign-in attempts');
  await expect(tasks.nth(0)).toContainText('ada');
  await expect(tasks.nth(0)).toContainText('In Progress');
  await expect(tasks.nth(1)).toContainText('In Review');
  await expect(tasks.nth(2)).toContainText('Done');
});

test('an epic’s progress reads as counts per stage beside a bar segmented by stage', async () => {
  await objectives.scenario('populated');
  await objectives.open();

  const passkeys = objectives.main().locator('[data-objective="E_passkeys"]');
  await expect(passkeys.locator('[data-count]')).toHaveText(['4', '1', '1']);
  const segments = passkeys.locator('.track [data-stage]');
  await expect(segments).toHaveCount(3);
  await expect(passkeys.locator('.track [data-stage="done"]')).toHaveCount(1);
  await expect(passkeys.locator('.track [data-stage="review"]')).toHaveCount(1);
  await expect(passkeys.locator('.track [data-stage="doing"]')).toHaveCount(1);

  const widths = await segments.evaluateAll((nodes) =>
    nodes.map((node) => node.getBoundingClientRect().width),
  );
  const [done = 0, review = 0, doing = 0] = widths;
  expect(done).toBeGreaterThan(review);
  expect(review).toBeCloseTo(doing, 0);
  expect(done + review + doing).toBeLessThanOrEqual(64.5);
});

test('an epic with nothing in review shows no review count, a lone stage is written out, and Won’t do work leaves the total', async () => {
  await objectives.scenario('populated');
  await objectives.open();

  const billing = objectives.main().locator('[data-objective="E_billing"]');
  await expect(billing.locator('[data-count]')).toHaveText(['3 open']);
  await expect(billing).not.toContainText('in review');
  await objectives.epicToggle('Billing page').click();
  const tasks = page
    .getByRole('list', { name: 'Tasks in Billing page' })
    .getByRole('listitem');
  await expect(tasks).toHaveCount(4);
  await expect(tasks.last()).toContainText('Add a receipt email');
  await expect(tasks.last()).toContainText('Won’t Do');
});

test('park, progress and priority overlays work as on Home', async () => {
  await objectives.open();
  const menu = await objectives.openMenu('Status page');
  await menu.getByLabel('Progress (%)').fill('40');
  await menu.getByRole('button', { name: 'Save' }).last().click();

  const status = objectives
    .epics('Public launch')
    .getByRole('listitem')
    .filter({ hasText: 'Status page' });
  await expect(status).toContainText('40%');

  const prioritising = await objectives.openMenu('Status page');
  await prioritising.getByLabel('Priority').selectOption('P2');
  await prioritising.getByRole('button', { name: 'Save' }).first().click();
  await expect(
    objectives.epicToggle('Status page').getByTitle('Set in Dash'),
  ).toHaveText(/^P2\s*, set in Dash$/u);

  const parking = await objectives.openMenu('Status page');
  await parking.getByRole('button', { name: 'Park' }).click();
  await expect(objectives.epics('Public launch')).not.toContainText(
    'Status page',
  );
  await objectives.toggle('Show', 'Parked');
  await page.keyboard.press('Escape');
  await expect(status).toContainText('Parked');
  const unparking = await objectives.openMenu('Status page');
  await unparking.getByRole('button', { name: 'Unpark' }).click();
  await expect(status).not.toContainText('Parked');
});

test('orphaned objectives list, and Delete and Move to… work as on Home', async () => {
  await page.request.post(
    `${missionControl}/objectives/__stub/orphan?id=PVT_deleted&title=Old%20roadmap`,
  );
  await page.request.post(
    `${missionControl}/objectives/__stub/orphan?id=PVT_moved&title=Moved%20roadmap`,
  );
  await objectives.open();

  await expect(
    objectives.main().getByRole('heading', {
      name: 'No longer in your trackers',
    }),
  ).toBeVisible();
  const deleted = objectives.main().locator('#orphan-PVT_deleted');
  await expect(deleted).toContainText('Old roadmap');
  await deleted.getByRole('button', { name: /^Delete/u }).click();
  await expect(deleted).toHaveCount(0);

  await objectives
    .main()
    .locator('#orphan-PVT_moved')
    .getByRole('button', { name: /^Move to…/u })
    .click();
  const picker = page.getByRole('dialog', { name: 'Move to…' });
  await picker
    .getByRole('button', { name: /^Docs refresh Initiative$/u })
    .click();
  await expect(picker).toHaveCount(0);
  await expect(objectives.main().locator('#orphan-PVT_moved')).toHaveCount(0);
});

test('the page reloads on the objectives synced event, without a reload', async () => {
  await objectives.scenario('populated');
  await objectives.open();
  await events.listening();
  await page.evaluate(() => {
    Object.assign(window, { stayedOnThisPage: true });
  });
  await expect(objectives.main()).not.toContainText('rate-limited');

  await objectives.scenario('sync-error');
  await page.request.post(`${missionControl}/objectives/__stub/synced`);

  await expect(objectives.main().getByRole('status')).toHaveText(
    'acme-labs: GitHub rate-limited the read.',
  );
  expect(
    await page.evaluate(() => 'stayedOnThisPage' in window),
    'the document was not reloaded',
  ).toBe(true);
  await objectives.scenario('populated');
});

test('at 390px the page does not scroll sideways and every control is a 44px tap target', async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  await objectives.open('?show=parked,done');
  await objectives.epicToggle('Sign-in with passkeys').click();
  await objectives.epicToggle('Status page').click();
  await expect(
    page.getByRole('list', { name: 'Tasks in Status page' }),
  ).toBeVisible();

  expect(await HomeLayout.sidewaysOverflow(page)).toBeLessThanOrEqual(0);
  expect(await objectives.smallControls()).toEqual([]);
  await page.setViewportSize({ width: 1280, height: 800 });
});
