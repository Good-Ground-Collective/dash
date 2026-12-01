import { expect, type Page, type Route, test } from '@playwright/test';
import { z } from 'zod';
import { phone } from './support/layout/tap-targets.ts';
import { HomeLayout } from './support/objectives/home-layout.ts';
import { ObjectivesPageDriver } from './support/objectives/objectives-page-driver.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

test.describe.configure({ mode: 'serial' });

let page: Page;
let objectives: ObjectivesPageDriver;

test.beforeAll(async ({ browser, baseURL }, testInfo) => {
  const missionControl = projectSettingsSchema.parse(
    testInfo.project.metadata,
  ).missionControlUrl;
  const context = await browser.newContext({ baseURL: baseURL ?? '' });
  page = await context.newPage();
  objectives = new ObjectivesPageDriver({ page, missionControl });
  await page.request.post(`${missionControl}/api/auth/__stub/reset`);
  await page.request.post(`${missionControl}/api/auth/__stub/sign-in`);
  await objectives.connectGithub();
  await objectives.scenario('populated');
});

test('the sync line is one line, and its popover shows each connection’s time', async () => {
  await objectives.open();

  const line = objectives.syncLine();
  await expect(line).toContainText('GitHub · synced 6 minutes ago');
  const box = await line.boundingBox();
  expect(box?.height ?? 0).toBeLessThan(60);
  await expect(page.getByRole('list', { name: 'Last synced' })).toHaveCount(0);
  await expect(objectives.main().getByRole('status')).toHaveCount(0);

  await line.focus();
  await page.keyboard.press('Enter');
  const synced = page.getByRole('list', { name: 'Last synced' });
  await expect(synced).toContainText('acme-labs');
  await expect(synced).toContainText('Synced 6 minutes ago');
  await page.keyboard.press('Escape');
  await expect(synced).toHaveCount(0);
  await expect(line).toBeFocused();
});

test('a connection’s last error stays visible beside the sync line and is in its popover', async () => {
  await objectives.scenario('sync-error');
  await objectives.open();

  await expect(objectives.syncLine()).toContainText('synced 6 minutes ago');
  await expect(objectives.main().getByRole('status')).toHaveText(
    'acme-labs: GitHub rate-limited the read.',
  );
  await expect(page.getByText('GitHub rate-limited the read.')).toHaveCount(1);
  await expect(objectives.initiativeTitles()).toHaveCount(2);

  await objectives.syncLine().click();
  await expect(page.getByText('GitHub rate-limited the read.')).toHaveCount(2);
  await page.keyboard.press('Escape');
  await objectives.scenario('populated');
});

test('with nothing set the filter row is only the Filter button', async () => {
  await objectives.open();

  await expect(objectives.filterButton()).toHaveText('Filter');
  await expect(objectives.removeButtons()).toHaveCount(0);
  await expect(
    objectives.main().getByRole('button', { name: 'Clear', exact: true }),
  ).toHaveCount(0);
});

test('the Filter popover shows done initiatives and keeps the choice in the URL', async () => {
  await objectives.open();
  await objectives.toggle('Show', 'Done');

  await expect(page).toHaveURL(/\/objectives\?show=done$/u);
  await expect(objectives.main()).toContainText('Private beta');
  await expect(objectives.filterButton()).toContainText('1 active');

  await objectives.toggle('Show', 'Done');
  await expect(page).toHaveURL(/\/objectives\?show=$/u);
  await expect(objectives.main()).not.toContainText('Private beta');
  await page.keyboard.press('Escape');
});

test('Escape and an outside click close the popover and return focus to the button', async () => {
  await objectives.open();

  await objectives.filterButton().click();
  await expect(objectives.filterPopover()).toBeVisible();
  await expect(objectives.filterPopover().getByRole('group')).toHaveText([
    /Show/u,
    /Priority/u,
    /Due/u,
  ]);
  await page.keyboard.press('Escape');
  await expect(objectives.filterPopover()).toHaveCount(0);
  await expect(objectives.filterButton()).toBeFocused();

  await objectives.filterButton().click();
  await expect(objectives.filterPopover()).toBeVisible();
  await page
    .getByRole('heading', { level: 1, name: 'Objectives' })
    .click({ position: { x: 2, y: 2 } });
  await expect(objectives.filterPopover()).toHaveCount(0);
  await expect(objectives.filterButton()).toBeFocused();
});

test('two quick toggles during a slow load both reach the URL', async () => {
  await objectives.open();
  const slow = async (route: Route): Promise<void> => {
    await new Promise((resolve) => setTimeout(resolve, 600));
    await route.continue();
  };
  await page.route('**/objectives/__data.json*', slow);
  await objectives.toggle('Priority', 'P1');
  await objectives.toggle('Priority', 'P2');
  await expect(page).toHaveURL(/\/objectives\?priority=P1(?:,|%2C)P2$/u);
  await page.unrouteAll({ behavior: 'wait' });
  await page.keyboard.press('Escape');
});

test('priority and due facets combine, narrow the epics and survive a reload', async () => {
  await objectives.open();
  await objectives.toggle('Priority', 'No priority');
  await expect(page).toHaveURL(/\/objectives\?priority=none$/u);
  await objectives.toggle('Due', 'No date');
  await expect(page).toHaveURL(/\/objectives\?priority=none&due=none$/u);
  await page.keyboard.press('Escape');

  await expect(objectives.initiativeTitles()).toHaveText([
    /^Public launch/u,
    /^Docs refresh/u,
  ]);
  await expect(
    objectives.epics('Public launch').getByRole('listitem'),
  ).toHaveCount(1);
  await expect(objectives.epics('Public launch')).toContainText('Status page');
  await expect(objectives.epics('Docs refresh')).not.toContainText(
    'Refresh API reference',
  );

  await page.reload();
  await expect(page).toHaveURL(/\/objectives\?priority=none&due=none$/u);
  await objectives.filterButton().click();
  await expect(
    objectives
      .filterPopover()
      .getByRole('group', { name: 'Priority' })
      .getByRole('checkbox', { name: 'No priority' }),
  ).toBeChecked();
  await page.keyboard.press('Escape');
  await expect(
    objectives.epics('Public launch').getByRole('listitem'),
  ).toHaveCount(1);
});

test('each active choice is a token that removes itself, and Clear removes them all', async () => {
  await objectives.open('?show=done&priority=none&due=none');

  await expect(objectives.removeButtons()).toHaveText([
    /Show: Done/u,
    /Priority: No priority/u,
    /Due: No date/u,
  ]);
  await expect(objectives.filterButton()).toContainText('3 active');

  await objectives
    .main()
    .getByRole('button', { name: 'Remove Priority No priority' })
    .click();
  await expect(page).toHaveURL(/\/objectives\?show=done&priority=&due=none$/u);
  await expect(objectives.removeButtons()).toHaveCount(2);
  await expect(objectives.removeButtons().nth(1)).toBeFocused();

  await objectives
    .main()
    .getByRole('button', { name: 'Clear', exact: true })
    .click();
  await expect(page).toHaveURL(/\/objectives\?show=$/u);
  await expect(objectives.removeButtons()).toHaveCount(0);
  await expect(objectives.filterButton()).toBeFocused();
  await expect(objectives.main()).not.toContainText('Private beta');
});

test('a filter URL round-trips: tokens and checkboxes match it, and a reload keeps it', async () => {
  await objectives.open('?show=done&priority=P1,none&due=week');

  await expect(objectives.removeButtons()).toHaveCount(4);
  await objectives.filterButton().click();
  const popover = objectives.filterPopover();
  for (const [group, option] of [
    ['Show', 'Done'],
    ['Priority', 'P1'],
    ['Priority', 'No priority'],
    ['Due', 'This week'],
  ] as const) {
    await expect(
      popover
        .getByRole('group', { name: group })
        .getByRole('checkbox', { name: option }),
    ).toBeChecked();
  }
  await expect(
    popover
      .getByRole('group', { name: 'Priority' })
      .getByRole('checkbox', { name: 'P2' }),
  ).not.toBeChecked();
  await page.keyboard.press('Escape');

  await page.reload();
  await expect(page).toHaveURL(
    /\/objectives\?show=done&priority=P1,none&due=week$/u,
  );
  await expect(objectives.removeButtons()).toHaveCount(4);
});

test('in the Due group No date stays on one line and never sits alone on a row', async () => {
  for (const width of [1280, phone.width, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await objectives.open();
    await objectives.filterButton().click();

    const noDate = page
      .getByRole('group', { name: 'Due' })
      .getByRole('checkbox', { name: 'No date' })
      .locator('..');
    await expect(noDate).toBeVisible();
    const lines = await noDate.evaluate((label) => {
      const words = [...label.childNodes].find(
        (node) =>
          node.nodeType === Node.TEXT_NODE &&
          /No date/u.test(node.textContent ?? ''),
      );
      if (words === undefined) return 0;
      const range = document.createRange();
      range.selectNodeContents(words);
      return range.getClientRects().length;
    });
    expect(lines, `lines of text at ${width} px`).toBe(1);
    const lastRow = await page
      .getByRole('group', { name: 'Due' })
      .locator('label')
      .evaluateAll((labels) => {
        const tops = labels.map((label) =>
          Math.round(label.getBoundingClientRect().top),
        );
        return tops.filter((top) => top === tops.at(-1)).length;
      });
    expect(
      lastRow,
      `options on the last Due row at ${width} px`,
    ).toBeGreaterThan(1);
    await page.keyboard.press('Escape');
  }
  await page.setViewportSize({ width: 1280, height: 800 });
});

test('the source facet is absent with one source, and a filter that hides everything names itself', async () => {
  await objectives.open('?source=jira&priority=P3');

  await objectives.filterButton().click();
  await expect(objectives.filterPopover()).toBeVisible();
  await expect(page.getByRole('group', { name: 'Source' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(objectives.main()).toContainText(
    'Nothing matches these filters',
  );
  await expect(objectives.main()).toContainText('Priority: P3');
});

test('at 390px the Filter button opens a bottom sheet with the groups and a Show N button', async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  await objectives.open();
  await expect(objectives.initiativeTitles()).toHaveCount(2);

  await objectives.filterButton().click();
  const sheet = objectives.filterSheet();
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole('group')).toHaveText([
    /Show/u,
    /Priority/u,
    /Due/u,
  ]);
  expect(await HomeLayout.sidewaysOverflow(page)).toBeLessThanOrEqual(0);
  expect(
    await objectives.smallControls(
      '[role="dialog"] button, [role="dialog"] label',
    ),
  ).toEqual([]);

  await sheet
    .getByRole('group', { name: 'Priority' })
    .getByRole('checkbox', { name: 'No priority' })
    .click();
  await expect(page).toHaveURL(/\/objectives\?priority=none$/u);
  const show = sheet.getByRole('button', { name: 'Show 2', exact: true });
  await expect(show).toBeVisible();

  await sheet.getByRole('button', { name: 'Clear', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(page).not.toHaveURL(/priority=none/u);
  await expect(
    sheet.getByRole('button', { name: 'Show 2', exact: true }),
  ).toBeFocused();
  await sheet
    .getByRole('group', { name: 'Priority' })
    .getByRole('checkbox', { name: 'No priority' })
    .click();
  await expect(page).toHaveURL(/\/objectives\?show=&priority=none$/u);

  await show.click();
  await expect(sheet).toHaveCount(0);
  await expect(page).toHaveURL(/\/objectives\?show=&priority=none$/u);
  await expect(
    objectives.main().getByRole('button', {
      name: 'Remove Priority No priority',
    }),
  ).toBeVisible();
  expect(await HomeLayout.sidewaysOverflow(page)).toBeLessThanOrEqual(0);
  expect(await objectives.smallControls()).toEqual([]);
  await page.setViewportSize({ width: 1280, height: 800 });
});
