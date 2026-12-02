import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { TapTargets } from './support/layout/tap-targets.ts';
import { ObjectivesPageDriver } from './support/objectives/objectives-page-driver.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

test.describe.configure({ mode: 'serial' });

let page: Page;
let missionControl = '';
let objectives: ObjectivesPageDriver;

test.beforeAll(async ({ browser, baseURL }, testInfo) => {
  missionControl = projectSettingsSchema.parse(
    testInfo.project.metadata,
  ).missionControlUrl;
  const context = await browser.newContext({ baseURL: baseURL ?? '' });
  page = await context.newPage();
  objectives = new ObjectivesPageDriver({ page, missionControl });
  await page.request.post(`${missionControl}/api/auth/__stub/reset`);
  await page.request.post(`${missionControl}/api/auth/__stub/sign-in`);
  await objectives.connectGithub();
  await objectives.scenario('with-jira');
});

test('a followed Jira idea links to its issue from its title and carries no source pill', async () => {
  await objectives.open();

  const idea = objectives
    .main()
    .locator('li.initiative')
    .filter({ has: page.getByRole('heading', { name: /Faster onboarding/u }) });
  await expect(
    idea.getByRole('heading', { level: 3 }).getByRole('link'),
  ).toHaveAttribute('href', 'https://acme.atlassian.net/browse/IDEA-1');
  await expect(idea.getByRole('link', { name: /on Jira$/u })).toHaveCount(0);
  await expect(
    idea.locator('.head').getByText('Jira', { exact: true }),
  ).toHaveCount(0);
});

test('an epic’s Open on Jira link has a 44 px hit area that leaves the task above it clickable', async () => {
  await objectives.open();

  const toggle = objectives.epicToggle('Guided setup');
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') {
    await toggle.click();
  }
  const epic = objectives
    .epics('Faster onboarding')
    .locator('li.epic')
    .filter({ hasText: 'Guided setup' });
  const open = epic.getByRole('link', { name: /^Open on Jira/u });
  const tasks = epic.getByRole('list', { name: 'Tasks in Guided setup' });
  const above = tasks.getByRole('link').last();
  await expect(above).toHaveAttribute(
    'href',
    /^https:\/\/acme\.atlassian\.net\/browse\/DL-2\d$/u,
  );
  await expect(epic.getByRole('link', { name: /more on Jira/u })).toHaveCount(
    0,
  );

  await TapTargets.expectHitAreaTallEnough(open);
  await TapTargets.expectLeavesNeighbourClickable(open, above);
});

test('the sync popover names the Jira connection by its site', async () => {
  await objectives.open();

  await objectives.syncLine().click();
  const synced = page.getByRole('list', { name: 'Last synced' });
  await expect(synced).toContainText('acme.atlassian.net');
  await expect(synced).not.toContainText('Ada Example');
  await page.keyboard.press('Escape');
});

test('neither a Jira epic under its initiative nor a standalone Jira epic carries a source pill', async () => {
  await objectives.open();

  const epic = objectives
    .epics('Faster onboarding')
    .locator('li.epic')
    .filter({ hasText: 'Guided setup' });
  await expect(epic).toHaveCount(1);
  await expect(epic.getByText('Jira', { exact: true })).toHaveCount(0);

  const standalone = objectives
    .main()
    .locator('li.initiative')
    .filter({ has: page.getByRole('heading', { name: /Standalone epic/u }) });
  await expect(standalone.getByText('Jira', { exact: true })).toHaveCount(0);
});

test('a Jira row’s overlay notes name Jira, not GitHub', async () => {
  await objectives.open();

  const menu = await objectives.openMenu('Faster onboarding');
  await expect(menu).toContainText('Jira');
  await expect(menu).not.toContainText('GitHub');
  await page.keyboard.press('Escape');
});

test('the Source facet offers Jira, and ?source=jira hides GitHub rows', async () => {
  await objectives.open();
  await objectives.filterButton().click();
  await expect(
    objectives
      .filterPopover()
      .getByRole('group', { name: 'Source' })
      .getByRole('checkbox', { name: 'Jira' }),
  ).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(objectives.initiativeTitles()).toContainText([
    'Public launch',
    'Faster onboarding',
  ]);

  await objectives.open('?source=jira');
  await expect(objectives.initiativeTitles()).toHaveText([
    /^Faster onboarding/u,
    /^Standalone epic/u,
  ]);
  await expect(objectives.main()).not.toContainText('Public launch');
});

test('a standalone Jira epic lists its tasks', async () => {
  await objectives.open('?source=jira');

  const standalone = objectives
    .main()
    .locator('li.initiative')
    .filter({ has: page.getByRole('heading', { name: /Standalone epic/u }) });
  await expect(standalone).toContainText('Loose child');
  await expect(
    standalone.getByRole('link', { name: /Loose child/u }),
  ).toHaveAttribute('href', 'https://acme.atlassian.net/browse/DL-23');
});

test('the Jira connection’s notice names the key Jira no longer shows', async () => {
  await objectives.open();

  await expect(objectives.main().getByRole('status')).toContainText(
    'Jira no longer shows DL-99',
  );
});
