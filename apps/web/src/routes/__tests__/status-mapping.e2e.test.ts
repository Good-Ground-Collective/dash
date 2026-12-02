import {
  expect,
  type Locator,
  type Page,
  test,
  type TestInfo,
} from '@playwright/test';
import { z } from 'zod';
import { phone, TapTargets } from './support/layout/tap-targets.ts';
import { ObjectivesPageDriver } from './support/objectives/objectives-page-driver.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

test.describe.configure({ mode: 'serial' });

let settings: Page;
let objectivesPage: Page;
let missionControl = '';
let objectives: ObjectivesPageDriver;

test.beforeAll(async ({ browser, baseURL }, testInfo: TestInfo) => {
  missionControl = projectSettingsSchema.parse(
    testInfo.project.metadata,
  ).missionControlUrl;
  const context = await browser.newContext({ baseURL: baseURL ?? '' });
  settings = await context.newPage();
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

/** The Settings › Status mapping page as a person mapping their trackers’ statuses sees it. */
class StatusMapping {
  static async open(page: Page = settings): Promise<void> {
    await page.goto('/settings/status-mapping');
    await expect(StatusMapping.panel(page)).toBeVisible();
    await expect(
      StatusMapping.panel(page).locator('select').first(),
    ).toBeEnabled();
  }

  static panel(page: Page = settings): Locator {
    return page.getByRole('region', { name: 'Status mapping', exact: true });
  }

  static tracker(title: string, page: Page = settings): Locator {
    return StatusMapping.panel(page).getByRole('region', {
      name: title,
      exact: true,
    });
  }

  static row(props: { title: string; status: string; page?: Page }): Locator {
    return StatusMapping.tracker(props.title, props.page).locator(
      `li[data-status="${props.status}"]`,
    );
  }

  static async overflow(page: Page): Promise<number> {
    return page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );
  }

  /** Every select and button in the panel is a 44 px tap target. */
  static async assertTapTargets(page: Page): Promise<void> {
    const controls = StatusMapping.panel(page).locator('select, button');
    expect(await controls.count()).toBeGreaterThan(0);
    for (const control of await controls.all()) {
      await TapTargets.expectTallEnough(control);
    }
  }
}

test('Status mapping is in the Settings sidebar and lists each GitHub Project with its statuses and their default stages', async () => {
  await StatusMapping.open();

  await expect(
    settings
      .getByRole('navigation', { name: 'Settings sections' })
      .getByRole('link', { name: 'Status mapping' }),
  ).toHaveAttribute('aria-current', 'page');
  await expect(
    StatusMapping.tracker('Public launch').getByRole('listitem'),
  ).toHaveCount(3);
  const review = StatusMapping.row({
    title: 'Public launch',
    status: 'In Review',
  });
  await expect(review).toContainText('Default: Review');
  await expect(review.getByRole('combobox')).toHaveValue('review');
  await expect(
    StatusMapping.row({
      title: 'Public launch',
      status: 'In Progress',
    }).getByRole('combobox'),
  ).toHaveValue('doing');
  await expect(
    review.getByRole('button', { name: /Reset to default/u }),
  ).toHaveCount(0);
  await expect(StatusMapping.panel()).toContainText('acme-labs');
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
  await StatusMapping.open();

  await StatusMapping.row({ title: 'Public launch', status: 'In Review' })
    .getByRole('combobox')
    .selectOption('done');

  await expect(
    StatusMapping.panel().getByRole('status').filter({ hasText: 'now Done' }),
  ).toBeVisible();
  await expect(
    passkeys.getByRole('button', { name: '5 done, 1 open', exact: true }),
  ).toBeVisible();
  await expect(
    passkeys.getByRole('button', { name: /in review/u }),
  ).toHaveCount(0);
  await expect(nickname).toHaveAttribute('data-stage', 'done');
  await expect(
    StatusMapping.row({
      title: 'Public launch',
      status: 'In Review',
    }).getByRole('button', { name: /Reset to default/u }),
  ).toBeVisible();
});

test('the choice is still there after a reload, and other Projects keep their own stages', async () => {
  await StatusMapping.open();

  await expect(
    StatusMapping.row({
      title: 'Public launch',
      status: 'In Review',
    }).getByRole('combobox'),
  ).toHaveValue('done');
  await expect(
    StatusMapping.row({
      title: 'Public launch',
      status: 'In Progress',
    }).getByRole('combobox'),
  ).toHaveValue('doing');
  await expect(
    StatusMapping.row({ title: 'Docs refresh', status: 'To do' }).getByRole(
      'combobox',
    ),
  ).toHaveValue('todo');
});

test('Reset to default clears the choice and Objectives shows the default stage again', async () => {
  const passkeys = objectives.main().locator('[data-objective="E_passkeys"]');
  await StatusMapping.open();
  const review = StatusMapping.row({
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

test('a change Mission Control refuses shows the problem and the row keeps the stage it had', async () => {
  await StatusMapping.open();
  const progress = StatusMapping.row({
    title: 'Public launch',
    status: 'In Progress',
  }).getByRole('combobox');
  await expect(progress).toHaveValue('doing');
  await settings.request.post(
    `${missionControl}/objectives/__stub/fail-status-change`,
  );

  await progress.selectOption('done');

  await expect(
    StatusMapping.panel().getByRole('alert').filter({
      hasText: 'couldn’t save the stage for In Progress',
    }),
  ).toBeVisible();
  await expect(progress).toHaveValue('doing');
});

test('a status first seen later appears by itself with its default stage', async () => {
  await StatusMapping.open();
  await expect(StatusMapping.tracker('acme.atlassian.net')).toHaveCount(0);

  await objectives.scenario('with-jira');
  await settings.request.post(`${missionControl}/objectives/__stub/synced`);

  const site = StatusMapping.tracker('acme.atlassian.net');
  await expect(site).toBeVisible();
  await expect(site).toContainText('Jira site');
  await expect(
    StatusMapping.row({ title: 'acme.atlassian.net', status: 'To do' }),
  ).toContainText('Default: To do');
});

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

    await StatusMapping.open(mobile);
    await expect(mobile.locator('html')).toHaveAttribute('data-mode', mode);
    await StatusMapping.row({
      title: 'Public launch',
      status: 'In Progress',
      page: mobile,
    })
      .getByRole('combobox')
      .selectOption('wont_do');
    await expect(
      StatusMapping.panel(mobile).getByRole('button', {
        name: /Reset to default/u,
      }),
    ).toBeVisible();

    expect(await StatusMapping.overflow(mobile)).toBeLessThanOrEqual(0);
    await StatusMapping.assertTapTargets(mobile);

    await StatusMapping.row({
      title: 'Public launch',
      status: 'In Progress',
      page: mobile,
    })
      .getByRole('button', { name: /Reset to default/u })
      .click();
    await context.close();
  });
}
