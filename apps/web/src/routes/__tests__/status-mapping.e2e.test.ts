import { expect, type Page, test, type TestInfo } from '@playwright/test';
import { z } from 'zod';
import { FieldMappingScenarios } from '#support/settings/field-mapping-scenarios.ts';
import { FieldMappingSection } from '#support/settings/field-mapping-section.ts';
import { StatusMappingPage } from '#support/settings/status-mapping-page.ts';
import { desktop, phone } from './support/layout/tap-targets.ts';
import { ObjectivesPageDriver } from './support/objectives/objectives-page-driver.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

test.describe.configure({ mode: 'serial' });

let settings: Page;
let objectivesPage: Page;
let missionControl = '';
let objectives: ObjectivesPageDriver;
let statusMapping: StatusMappingPage;
let scenarios: FieldMappingScenarios;

test.beforeAll(async ({ browser, baseURL }, testInfo: TestInfo) => {
  missionControl = projectSettingsSchema.parse(
    testInfo.project.metadata,
  ).missionControlUrl;
  const context = await browser.newContext({ baseURL: baseURL ?? '' });
  settings = await context.newPage();
  statusMapping = new StatusMappingPage({ page: settings });
  scenarios = new FieldMappingScenarios({ page: settings, missionControl });
  objectivesPage = await context.newPage();
  objectives = new ObjectivesPageDriver({
    page: objectivesPage,
    missionControl,
  });
  await settings.request.post(`${missionControl}/api/auth/__stub/reset`);
  await settings.request.post(`${missionControl}/api/auth/__stub/sign-in`);
  await objectives.connectGithub();
  await objectives.scenario('populated');
});

test('Status mapping is in the Settings sidebar and lists each GitHub Project with its statuses and their default stages', async () => {
  await statusMapping.open();

  await expect(
    settings
      .getByRole('navigation', { name: 'Settings sections' })
      .getByRole('link', { name: 'Status mapping' }),
  ).toHaveAttribute('aria-current', 'page');
  await expect(
    statusMapping.tracker('Public launch').getByRole('listitem'),
  ).toHaveCount(4);
  const review = statusMapping.row({
    title: 'Public launch',
    status: 'In Review',
  });
  await expect(review).toContainText('Default: Review');
  await expect(review.getByRole('combobox')).toHaveValue('review');
  await expect(
    statusMapping
      .row({
        title: 'Public launch',
        status: 'In Progress',
      })
      .getByRole('combobox'),
  ).toHaveValue('doing');
  await expect(
    review.getByRole('button', { name: /Reset to default/u }),
  ).toHaveCount(0);
  await expect(statusMapping.panel()).toContainText('acme-labs');
});

test('changing a stage saves it and Objectives, already open, shows it without a reload', async () => {
  await objectives.open();
  const passkeys = objectives.main().locator('[data-objective="E_passkeys"]');
  await expect(
    passkeys.getByRole('button', {
      name: '4 done, 1 in review, 1 open',
      exact: true,
    }),
  ).toBeVisible();
  await objectives.epicToggle('Sign-in with passkeys').click();
  const nickname = objectivesPage.locator('[data-task]').filter({
    hasText: 'Show a passkey nickname',
  });
  await expect(nickname).toHaveAttribute('data-stage', 'review');
  await statusMapping.open();

  await statusMapping
    .row({ title: 'Public launch', status: 'In Review' })
    .getByRole('combobox')
    .selectOption('done');

  await expect(
    statusMapping.panel().getByRole('status').filter({ hasText: 'now Done' }),
  ).toBeVisible();
  await expect(
    passkeys.getByRole('button', { name: '5 done, 1 open', exact: true }),
  ).toBeVisible();
  await expect(
    passkeys.getByRole('button', { name: /in review/u }),
  ).toHaveCount(0);
  await expect(nickname).toHaveAttribute('data-stage', 'done');
  await expect(
    statusMapping
      .row({
        title: 'Public launch',
        status: 'In Review',
      })
      .getByRole('button', { name: /Reset to default/u }),
  ).toBeVisible();
});

test('the choice is still there after a reload, and other Projects keep their own stages', async () => {
  await statusMapping.open();

  await expect(
    statusMapping
      .row({
        title: 'Public launch',
        status: 'In Review',
      })
      .getByRole('combobox'),
  ).toHaveValue('done');
  await expect(
    statusMapping
      .row({
        title: 'Public launch',
        status: 'In Progress',
      })
      .getByRole('combobox'),
  ).toHaveValue('doing');
  await expect(
    statusMapping
      .row({ title: 'Docs refresh', status: 'To do' })
      .getByRole('combobox'),
  ).toHaveValue('todo');
});

test('Reset to default clears the choice and Objectives shows the default stage again', async () => {
  const passkeys = objectives.main().locator('[data-objective="E_passkeys"]');
  await statusMapping.open();
  const review = statusMapping.row({
    title: 'Public launch',
    status: 'In Review',
  });

  await review.getByRole('button', { name: /Reset to default/u }).click();

  await expect(review.getByRole('combobox')).toHaveValue('review');
  await expect(
    review.getByRole('button', { name: /Reset to default/u }),
  ).toHaveCount(0);
  await expect(
    passkeys.getByRole('button', {
      name: '4 done, 1 in review, 1 open',
      exact: true,
    }),
  ).toBeVisible();
});

test('a QA status defaults to Verification, and a status moved there counts as done', async () => {
  const passkeys = objectives.main().locator('[data-objective="E_passkeys"]');
  await statusMapping.open();
  const qa = statusMapping.row({ title: 'Public launch', status: 'QA' });
  await expect(qa).toContainText('Default: Verification');
  await expect(qa.getByRole('combobox')).toHaveValue('verification');
  const review = statusMapping.row({
    title: 'Public launch',
    status: 'In Review',
  });

  await review.getByRole('combobox').selectOption('verification');

  await expect(
    statusMapping
      .panel()
      .getByRole('status')
      .filter({ hasText: 'now Verification' }),
  ).toBeVisible();
  await expect(
    passkeys.getByRole('button', { name: '5 done, 1 open', exact: true }),
  ).toBeVisible();
  await expect(
    objectivesPage
      .locator('[data-task]')
      .filter({ hasText: 'Show a passkey nickname' }),
  ).toHaveAttribute('data-stage', 'verification');
  await review.getByRole('button', { name: /Reset to default/u }).click();
  await expect(review.getByRole('combobox')).toHaveValue('review');
});

test('a change Mission Control refuses shows the problem and the row keeps the stage it had', async () => {
  await statusMapping.open();
  const progress = statusMapping
    .row({
      title: 'Public launch',
      status: 'In Progress',
    })
    .getByRole('combobox');
  await expect(progress).toHaveValue('doing');
  await settings.request.post(
    `${missionControl}/objectives/__stub/fail-status-change`,
  );

  await progress.selectOption('done');

  await expect(
    statusMapping.panel().getByRole('alert').filter({
      hasText: 'couldn’t save the stage for In Progress',
    }),
  ).toBeVisible();
  await expect(progress).toHaveValue('doing');
});

test('a status first seen later appears by itself with its default stage', async () => {
  await statusMapping.open();
  await expect(statusMapping.tracker('acme.atlassian.net')).toHaveCount(0);

  await objectives.scenario('with-jira');
  await settings.request.post(`${missionControl}/objectives/__stub/synced`);

  const site = statusMapping.tracker('acme.atlassian.net');
  await expect(site).toBeVisible();
  await expect(site).toContainText('Jira site');
  await expect(
    statusMapping.row({ title: 'acme.atlassian.net', status: 'To do' }),
  ).toContainText('Default: To do');
});

for (const [width, viewport] of [
  ['desktop width', desktop],
  ['390 px', phone],
] as const) {
  test.describe(`priority and due date at ${width}`, () => {
    test.beforeAll(async () => {
      await settings.setViewportSize(viewport);
      await objectives.scenario('with-jira');
      await settings.request.post(
        `${missionControl}/objectives/__stub/clear-field-mapping`,
      );
    });

    test.afterAll(async () => {
      await settings.setViewportSize(desktop);
    });

    test.afterEach(async () => {
      expect(
        await statusMapping.overflow(),
        'px the page scrolls sideways',
      ).toBeLessThanOrEqual(0);
    });

    test('each GitHub organization and Jira space has a section, and the fields are read only when it opens', async () => {
      await scenarios.readsFieldsOnOpen();
    });

    test('choosing an organization’s priority field lists its values by the default rule, and a mapped value can be reset', async () => {
      await scenarios.mapsOrganizationPriority();
    });

    test('the due date field starts at none and Reset to default goes back to it', async () => {
      await scenarios.resetsDueDate();
    });

    test('two Jira spaces on one site keep different choices', async () => {
      await scenarios.keepsSpacesApart();
    });

    test('a mapping Mission Control refuses shows the problem in its row and keeps the choice', async () => {
      await scenarios.showsRefusedSave();
    });

    test('a stored field can be reset while the fields can’t be listed', async () => {
      await scenarios.resetsWhileFieldsUnavailable();
    });

    test('the sections still show when the status lists can’t be read', async () => {
      await scenarios.keepsSectionsWithoutStatusLists();
    });
  });
}

for (const mode of ['light', 'dark'] as const) {
  test(`at 390 px in ${mode} mode the page does not scroll sideways and every control is a 44 px target`, async ({
    browser,
    baseURL,
  }) => {
    const context = await browser.newContext({
      baseURL: baseURL ?? '',
      viewport: phone,
      storageState: await settings.context().storageState(),
    });
    await context.addCookies([
      { name: 'dash-mode', value: mode, url: baseURL ?? '' },
    ]);
    const mobile = await context.newPage();

    const onPhone = new StatusMappingPage({ page: mobile });
    await onPhone.open();
    await expect(mobile.locator('html')).toHaveAttribute('data-mode', mode);
    await onPhone
      .row({
        title: 'Public launch',
        status: 'In Progress',
      })
      .getByRole('combobox')
      .selectOption('wont_do');
    await expect(
      onPhone
        .row({
          title: 'Public launch',
          status: 'In Progress',
        })
        .getByRole('button', { name: /Reset to default/u }),
    ).toBeVisible();

    const nbnd = new FieldMappingSection({
      region: onPhone.tracker('NBND'),
    });
    await nbnd.open();
    await nbnd.choose('Lowest', 'none');
    await nbnd.expectStacked('Lowest');

    expect(await onPhone.overflow()).toBeLessThanOrEqual(0);
    await onPhone.assertTapTargets();
    await nbnd.clear('Lowest');

    await onPhone
      .row({
        title: 'Public launch',
        status: 'In Progress',
      })
      .getByRole('button', { name: /Reset to default/u })
      .click();
    await context.close();
  });
}
