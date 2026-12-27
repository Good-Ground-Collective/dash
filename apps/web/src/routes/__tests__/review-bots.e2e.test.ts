import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { phone, TapTargets } from './support/layout/tap-targets.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

test.describe.configure({ mode: 'serial' });

let page: Page;
let missionControl = '';

/** Finds the pieces of Settings → Review bots, which lists each GitHub connection with its bots. */
class Section {
  static async open(): Promise<void> {
    await page.request.post(`${missionControl}/api/auth/__stub/reset`);
    await page.request.post(`${missionControl}/api/auth/__stub/sign-in`);
    await page.request.post(
      `${missionControl}/integrations/github/__stub/feed?name=populated`,
    );
    await page.goto('/settings/review-bots');
  }

  static connection(login: string) {
    return page.getByRole('region', { name: login, exact: true });
  }

  static async overflow(): Promise<number> {
    return page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );
  }
}

test.beforeAll(async ({ browser, baseURL }, testInfo) => {
  missionControl = projectSettingsSchema.parse(
    testInfo.project.metadata,
  ).missionControlUrl;
  const context = await browser.newContext({ baseURL: baseURL ?? '' });
  page = await context.newPage();
});

test.beforeEach(async () => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await Section.open();
});

test('lists each connection with the default bot until it is changed', async () => {
  await expect(
    page
      .getByRole('navigation', { name: 'Settings sections' })
      .getByRole('link', { name: 'Review bots' }),
  ).toHaveAttribute('aria-current', 'page');
  for (const login of ['acme-labs', 'night-shift', 'ada']) {
    await expect(Section.connection(login)).toBeVisible();
  }

  const acme = Section.connection('acme-labs');

  await expect(acme).toContainText('acme-review-bot');
  await expect(acme).toContainText('The default review bot');
});

test('adds a bot normalised and keeps it across a reload, then removes it', async () => {
  const acme = Section.connection('acme-labs');
  await expect(acme).toContainText('acme-review-bot');

  await acme.getByLabel('Bot login').fill('  Octo-Review-Bot[bot] ');
  await acme.getByRole('button', { name: 'Add review bot' }).click();

  await expect(acme).toContainText('octo-review-bot');
  await expect(acme).toContainText(
    'Reviews by these bots show as bot verdicts',
  );
  await expect(acme.getByLabel('Bot login')).toHaveValue('');
  await expect(Section.connection('night-shift')).toContainText(
    'The default review bot',
  );
  await page.reload();
  await expect(acme).toContainText('octo-review-bot');

  await acme
    .getByRole('button', { name: /^Remove review bot octo-review-bot/u })
    .click();

  await expect(acme).not.toContainText('octo-review-bot');
});

test('an empty list says there are no bot verdicts', async () => {
  const night = Section.connection('night-shift');
  await night
    .getByRole('button', { name: /^Remove review bot acme-review-bot/u })
    .click();

  await expect(night).toContainText('No review bots');
});

test('refuses a login GitHub could not have', async () => {
  const acme = Section.connection('acme-labs');

  await acme.getByLabel('Bot login').fill('not a login');
  await acme.getByRole('button', { name: 'Add review bot' }).click();

  await expect(acme.getByRole('alert')).toContainText(
    'does not allow that as a login',
  );
});

test('fits a phone with 44 px targets', async () => {
  await page.setViewportSize(phone);
  const acme = Section.connection('acme-labs');
  await expect(acme).toContainText('acme-review-bot');

  expect(await Section.overflow()).toBeLessThanOrEqual(0);
  await TapTargets.expectTallEnough(acme.getByLabel('Bot login'));
  await TapTargets.expectTallEnough(
    acme.getByRole('button', { name: 'Add review bot' }),
  );
  await TapTargets.expectTallEnough(
    acme.getByRole('button', { name: /^Remove review bot/u }),
  );
});

test('with no GitHub connections, offers to connect GitHub', async () => {
  await page.request.post(
    `${missionControl}/integrations/github/__stub/feed?name=not-connected`,
  );
  await page.setViewportSize(phone);
  await page.goto('/settings/review-bots');

  const empty = page.getByRole('region', { name: 'Review bots', exact: true });
  await expect(empty).toContainText('No GitHub connections');
  const connect = empty.getByRole('link', { name: 'Connect GitHub' });
  await expect(connect).toHaveAttribute(
    'href',
    '/settings/integrations/github',
  );
  await TapTargets.expectTallEnough(connect);
});
