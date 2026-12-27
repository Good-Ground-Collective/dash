import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { phone, TapTargets } from './support/layout/tap-targets.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

test.describe.configure({ mode: 'serial' });

let page: Page;
let missionControl = '';

const jira = 'https://example.atlassian.net/browse/ABC-<num>';
const linear = 'https://linear.example.com/example-team/issue/LIN-<num>';

/** Finds the pieces of Settings → Ticket links, which lists each GitHub connection with its rules. */
class Section {
  static async open(): Promise<void> {
    await page.request.post(`${missionControl}/api/auth/__stub/reset`);
    await page.request.post(`${missionControl}/api/auth/__stub/sign-in`);
    await page.request.post(
      `${missionControl}/integrations/github/__stub/feed?name=populated`,
    );
    await page.goto('/settings/ticket-links');
  }

  static connection(login: string) {
    return page.getByRole('region', { name: login, exact: true });
  }

  static async addRule(props: {
    login: string;
    prefix: string;
    urlTemplate: string;
  }): Promise<void> {
    const connection = Section.connection(props.login);
    await connection.getByLabel('Ticket prefix').fill(props.prefix);
    await connection.getByLabel('Ticket address').fill(props.urlTemplate);
    await connection.getByRole('button', { name: 'Add ticket link' }).click();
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

test('lists each connection with no ticket links to start', async () => {
  await expect(
    page
      .getByRole('navigation', { name: 'Settings sections' })
      .getByRole('link', { name: 'Ticket links' }),
  ).toHaveAttribute('aria-current', 'page');
  for (const login of ['acme-labs', 'night-shift', 'ada']) {
    await expect(Section.connection(login)).toBeVisible();
  }

  await expect(Section.connection('acme-labs')).toContainText(
    'No ticket links yet',
  );
  await expect(page.getByText('browse/ABC-<num>')).toBeVisible();
});

test('previews the address as it is typed, then adds the rule and keeps it across a reload', async () => {
  const acme = Section.connection('acme-labs');
  await expect(acme).toContainText('No ticket links yet');

  await acme.getByLabel('Ticket prefix').fill('ENG_');
  await acme
    .getByLabel('Ticket address')
    .fill('https://example.atlassian.net/browse/ENG_<num>');

  await expect(acme).toContainText(
    'ENG_1234 → https://example.atlassian.net/browse/ENG_1234',
  );

  await acme.getByRole('button', { name: 'Add ticket link' }).click();

  await expect(acme.getByRole('list')).toContainText('ENG_');
  await expect(acme.getByLabel('Ticket prefix')).toHaveValue('');
  await expect(Section.connection('night-shift')).toContainText(
    'No ticket links yet',
  );
  await page.reload();
  await expect(acme.getByRole('list')).toContainText('ENG_');
});

test('adds a rule to a user account connection and removes it', async () => {
  await Section.addRule({ login: 'ada', prefix: 'LIN-', urlTemplate: linear });
  const guest = Section.connection('ada');
  await expect(guest.getByRole('list')).toContainText('LIN-');

  await guest
    .getByRole('button', { name: /^Remove ticket link LIN- from ada/u })
    .click();

  await expect(guest).toContainText('No ticket links yet');
});

test('refuses an address without <num> or https, and a missing prefix, in place', async () => {
  const acme = Section.connection('acme-labs');
  await expect(acme).toContainText('No ticket links yet');

  await Section.addRule({
    login: 'acme-labs',
    prefix: 'ABC-',
    urlTemplate: 'https://example.atlassian.net/browse/ABC-1',
  });
  await expect(acme.getByRole('alert')).toContainText('<num> exactly once');

  await acme.getByLabel('Ticket address').fill('http://example.com/<num>');
  await expect(acme.getByRole('alert')).toContainText('start with https://');

  await acme.getByLabel('Ticket prefix').fill('AB C-');
  await expect(acme.getByRole('alert').first()).toContainText(
    'letters, digits',
  );
  await expect(acme.getByRole('list')).toHaveCount(0);
});

test('refuses a prefix the connection already has', async () => {
  await Section.addRule({
    login: 'acme-labs',
    prefix: 'ABC-',
    urlTemplate: jira,
  });
  const acme = Section.connection('acme-labs');
  await expect(acme.getByRole('list')).toContainText('ABC-');

  await Section.addRule({
    login: 'acme-labs',
    prefix: 'ABC-',
    urlTemplate: linear,
  });

  await expect(acme.getByRole('alert')).toContainText(
    'already has a ticket link',
  );
});

test('fits a phone with 44 px targets', async () => {
  await Section.addRule({
    login: 'acme-labs',
    prefix: 'ABC-',
    urlTemplate: jira,
  });
  await page.setViewportSize(phone);
  const acme = Section.connection('acme-labs');
  await expect(acme.getByRole('list')).toContainText('ABC-');

  expect(await Section.overflow()).toBeLessThanOrEqual(0);
  await TapTargets.expectTallEnough(acme.getByLabel('Ticket prefix'));
  await TapTargets.expectTallEnough(acme.getByLabel('Ticket address'));
  await TapTargets.expectTallEnough(
    acme.getByRole('button', { name: 'Add ticket link' }),
  );
  await TapTargets.expectTallEnough(
    acme.getByRole('button', { name: /^Remove ticket link/u }),
  );
});

test('with no GitHub connections, offers to connect GitHub', async () => {
  await page.request.post(
    `${missionControl}/integrations/github/__stub/feed?name=not-connected`,
  );
  await page.setViewportSize(phone);
  await page.goto('/settings/ticket-links');

  const empty = page.getByRole('region', { name: 'Ticket links', exact: true });
  await expect(empty).toContainText('No GitHub connections');
  const connect = empty.getByRole('link', { name: 'Connect GitHub' });
  await expect(connect).toHaveAttribute(
    'href',
    '/settings/integrations/github',
  );
  await TapTargets.expectTallEnough(connect);
});
