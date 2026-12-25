import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { ConnectGithubStep } from './support/github/connect-github-step.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

test.describe.configure({ mode: 'serial' });

let page: Page;
let missionControl = '';
let connectGithub: ConnectGithubStep;

test.beforeAll(async ({ browser, baseURL }, testInfo) => {
  missionControl = projectSettingsSchema.parse(
    testInfo.project.metadata,
  ).missionControlUrl;
  page = await browser.newPage({ baseURL: baseURL ?? '' });
  connectGithub = new ConnectGithubStep({ page, missionControl });
  await page.request.post(`${missionControl}/api/auth/__stub/reset`);
});

test('a signed-out visitor is sent to sign in', async () => {
  await page.goto('/setup/github');
  await expect(page).toHaveURL('/sign-in');
  await page.request.post(`${missionControl}/api/auth/__stub/sign-in`);
});

test('before GitHub is linked, the step offers to connect it', async () => {
  await page.goto('/setup/github');

  const title = page.getByRole('heading', { name: 'Connect GitHub' });
  await expect(title).toBeFocused();
  await expect(title).toHaveAccessibleDescription('Connect · optional');
  const connect = connectGithub.accounts().getByRole('link', {
    name: 'Connect GitHub',
  });
  await expect(connect).toHaveAttribute('href', /returnTo=%2Fsetup%2Fgithub/u);
  await expect(
    page.getByRole('status').filter({ hasText: 'GitHub isn’t connected yet.' }),
  ).toBeAttached();
});

test('authorizing comes back linked, with every account and its install state', async () => {
  await connectGithub
    .accounts()
    .getByRole('link', { name: 'Connect GitHub' })
    .click();

  await expect(page).toHaveURL('/setup/github');
  await expect(
    page.getByRole('status').filter({ hasText: 'GitHub is connected.' }),
  ).toBeVisible();
  await expect(connectGithub.accounts().getByRole('listitem')).toHaveCount(6);
  await expect(connectGithub.row('ada')).toContainText('Personal account');
  await expect(connectGithub.row('acme-labs')).toContainText(
    'Organisation · you’re an owner',
  );
  await expect(connectGithub.row('acme-labs')).toContainText('Installed');
  await expect(connectGithub.row('acme-labs')).toContainText(
    '3 selected repositories',
  );
  await expect(connectGithub.row('night-shift')).toContainText(
    'Organisation · you’re a member',
  );
  await expect(connectGithub.row('old-co')).toContainText('Suspended');
  await expect(connectGithub.row('other-team')).toContainText(
    'In another workspace',
  );
  await expect(connectGithub.row('other-team').getByRole('link')).toHaveCount(
    0,
  );
  await expect(connectGithub.row('rate-limited')).toContainText(
    'Installed · details missing',
  );
  await expect(connectGithub.row('rate-limited')).toContainText('RL');
  await expect(
    page.getByRole('link', { name: 'Manage acme-labs' }),
  ).toHaveAttribute('href', 'https://github.com/settings/installations/1001');
});

test('installing on an account comes back installed', async () => {
  await page.getByRole('link', { name: 'Install app ada' }).click();

  await expect(page).toHaveURL('/setup/github');
  await expect(
    page.getByRole('status').filter({ hasText: /^Installed\./u }),
  ).toBeVisible();
  await expect(connectGithub.row('ada')).toContainText('All repositories (12)');
  await expect(page.getByRole('link', { name: 'Manage ada' })).toBeVisible();
});

test('a request from GitHub’s picker says it waits for an owner', async () => {
  await page.getByRole('link', { name: 'Add another account' }).click();

  await expect(page).toHaveURL('/setup/github');
  await expect(
    page.getByRole('status').filter({
      hasText:
        'Request sent. The account appears here once an owner installs the app.',
    }),
  ).toBeVisible();
  await page.reload();
  await expect(page.getByText('Request sent.')).toHaveCount(0);
});

test('a failed trip to GitHub is announced as an alert', async () => {
  await page.goto('/setup/github?connect=error&provider=github&reason=denied');

  await expect(page).toHaveURL('/setup/github');
  await expect(
    page
      .getByRole('alert')
      .filter({ hasText: 'GitHub access wasn’t granted.' }),
  ).toBeVisible();
});

test('a list that fails to load can be tried again', async () => {
  await connectGithub.scenario('failing');
  await page.reload();

  await expect(
    page
      .getByRole('region', { name: 'GitHub accounts' })
      .getByText(/couldn’t load your GitHub accounts/u),
  ).toBeVisible();
  await connectGithub.scenario('linked');
  await page.getByRole('button', { name: 'Try again' }).click();

  await expect(connectGithub.accounts().getByRole('listitem')).toHaveCount(6);
  await expect(connectGithub.accounts()).toBeFocused();
});

test('coming back to the tab refreshes the list quietly', async () => {
  await connectGithub.scenario('failing');
  await connectGithub.returnToTab(502);
  await expect(connectGithub.accounts().getByRole('listitem')).toHaveCount(6);
  await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(0);
  await expect(page.getByText(/couldn’t load/u)).toHaveCount(0);

  await connectGithub.scenario('linked');
  await page.request.get(
    `${missionControl}/integrations/github/__stub/install?login=night-shift`,
    { maxRedirects: 0 },
  );
  await connectGithub.returnToTab(200);
  await expect(connectGithub.row('night-shift')).toContainText(
    'All repositories (12)',
  );
});

test('naming an organisation offers Request install, then shows it pending until an owner installs', async () => {
  await page.reload();
  const field = page.getByLabel('Request the app for an organisation');
  await expect(
    page
      .getByRole('list', { name: 'Suggested from your public memberships' })
      .getByRole('button', { name: 'initech' }),
  ).toBeVisible();

  await field.fill('globex');
  await page.getByRole('button', { name: 'Find' }).click();
  await expect(connectGithub.row('globex')).toContainText('Organisation');
  await page.getByRole('link', { name: 'Request install globex' }).click();

  await expect(page).toHaveURL('/setup/github');
  await expect(
    page.getByRole('status').filter({ hasText: /^Request sent\./u }),
  ).toBeVisible();
  await expect(connectGithub.row('globex')).toContainText(
    'Install requested · pending',
  );
  const requestAgain = connectGithub
    .row('globex')
    .getByRole('link', { name: 'Request again' });
  await expect(requestAgain).toBeVisible();
  await requestAgain.click();

  await expect(page).toHaveURL('/setup/github');
  await expect(connectGithub.row('globex')).toContainText(
    'Install requested · pending',
  );

  await page.request.get(
    `${missionControl}/integrations/github/__stub/install?login=globex`,
    { maxRedirects: 0 },
  );
  await page.reload();
  await expect(connectGithub.row('globex')).toContainText('Installed');
});

test('a suggestion looks its organisation up', async () => {
  await page
    .getByRole('list', { name: 'Suggested from your public memberships' })
    .getByRole('button', { name: 'initech' })
    .click();

  await expect(
    page.getByRole('link', { name: 'Request install initech' }),
  ).toBeVisible();
  await expect(
    page.getByRole('list', { name: 'Suggested from your public memberships' }),
  ).toHaveCount(0);
});

test('an organisation GitHub doesn’t have is explained beside the field', async () => {
  await page.getByLabel('Request the app for an organisation').fill('nobody');
  await page.getByRole('button', { name: 'Find' }).click();

  await expect(
    page
      .getByRole('alert')
      .filter({ hasText: 'GitHub has no organisation called nobody.' }),
  ).toBeVisible();
  await expect(
    page.getByLabel('Request the app for an organisation'),
  ).toHaveAttribute('aria-invalid', 'true');
});

test('coming back to the tab gives a looked-up organisation a fresh install link', async () => {
  const link = page.getByRole('link', { name: 'Request install initech' });
  const before = (await link.getAttribute('href')) ?? '';
  const answered = page.waitForResponse(
    (response) =>
      response.url().includes('/accounts/lookup') &&
      response.url().includes('login=initech'),
  );

  await page.evaluate(() => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await answered;

  await expect(link).toHaveAttribute('href', /link=\d+/u);
  await expect(link).not.toHaveAttribute('href', before);
});

test('a failed quiet reload still refreshes the install links left on screen', async () => {
  const link = page.getByRole('link', { name: 'Request install initech' });
  const before = (await link.getAttribute('href')) ?? '';
  await connectGithub.scenario('failing');
  const lookedUp = page.waitForRequest('**/accounts/lookup*');

  await connectGithub.returnToTab(502);
  await lookedUp;

  await expect(link).not.toHaveAttribute('href', before);
  await connectGithub.scenario('linked');
});

test('a signed-out reload skips organisation lookups', async () => {
  const link = page.getByRole('link', { name: 'Request install initech' });
  const before = await link.getAttribute('href');
  await page.route('**/integrations/github/accounts?*', (route) =>
    route.fulfill({ status: 401 }),
  );

  await connectGithub.expectNoLookups(async () => {
    await connectGithub.returnToTab(401);
    await expect(connectGithub.accounts()).toContainText(
      'Your Dash session ended',
    );
  });

  await page.unroute('**/integrations/github/accounts?*');
  await connectGithub.returnToTab(200);
  await expect(link).toBeVisible();
  await expect(link).not.toHaveAttribute('href', before ?? '');
});

test('the list shows as soon as it loads, without waiting for the organisation lookups', async () => {
  const { promise: held, resolve: release } = Promise.withResolvers<void>();
  await page.route('**/integrations/github/accounts/lookup*', async (route) => {
    await held;
    await route.continue();
  });
  for (const step of ['install?login=rate-limited', 'request?login=initech']) {
    await page.request.get(
      `${missionControl}/integrations/github/__stub/${step}`,
      { maxRedirects: 0 },
    );
  }

  await page.evaluate(() => {
    document.dispatchEvent(new Event('visibilitychange'));
  });

  await expect(connectGithub.row('rate-limited')).toContainText(
    'All repositories (12)',
  );
  await expect(
    page.getByRole('status').filter({ hasText: /^8 GitHub accounts,/u }),
  ).toBeAttached();
  const answered = page.waitForResponse((response) =>
    response.url().includes('/accounts/lookup'),
  );
  release();
  await answered;
  await page.unroute('**/integrations/github/accounts/lookup*');
});

test('no organisation lookups run when the list isn’t linked', async () => {
  await expect(connectGithub.row('initech')).toBeVisible();
  await connectGithub.scenario('authorize');

  await connectGithub.expectNoLookups(async () => {
    await connectGithub.returnToTab(200);
    await expect(
      connectGithub.accounts().getByRole('link', { name: 'Connect GitHub' }),
    ).toBeVisible();
  });
  await connectGithub.scenario('linked');
});

test('a request through a link that expired says Dash didn’t record it', async () => {
  await page.goto(
    '/setup/github?connect=error&provider=github&reason=request-unrecorded',
  );

  await expect(
    page.getByRole('alert').filter({
      hasText: 'GitHub sent your request, but its link had expired',
    }),
  ).toBeVisible();
  await expect(page.getByText('Request sent.')).toHaveCount(0);
});

test('the step fits a phone without scrolling sideways', async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  const overflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  await page.setViewportSize({ width: 1280, height: 800 });
});

test('Skip for now and Continue both go home', async () => {
  await page.getByRole('link', { name: 'Skip for now' }).click();
  await expect(page).toHaveURL('/');

  await page.goto('/setup/github');
  await page.getByRole('link', { name: 'Continue' }).click();
  await expect(page).toHaveURL('/');
});
