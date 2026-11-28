import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

test.describe.configure({ mode: 'serial' });

let page: Page;
let missionControl = '';

/** The Connect GitHub step as the person sees it. */
class ConnectStep {
  static accounts(): ReturnType<Page['getByRole']> {
    return page.getByRole('region', { name: 'GitHub accounts' });
  }

  static row(login: string): ReturnType<Page['getByRole']> {
    return ConnectStep.accounts()
      .getByRole('listitem')
      .filter({ hasText: login });
  }

  static async scenario(
    scenario: 'authorize' | 'linked' | 'failing',
  ): Promise<void> {
    await page.request.post(
      `${missionControl}/integrations/github/__stub/scenario?name=${scenario}`,
    );
  }
}

test.beforeAll(async ({ browser, baseURL }, testInfo) => {
  missionControl = projectSettingsSchema.parse(
    testInfo.project.metadata,
  ).missionControlUrl;
  page = await browser.newPage({ baseURL: baseURL ?? '' });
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
  const connect = ConnectStep.accounts().getByRole('link', {
    name: 'Connect GitHub',
  });
  await expect(connect).toHaveAttribute('href', /returnTo=%2Fsetup%2Fgithub/u);
  await expect(
    page.getByRole('status').filter({ hasText: 'GitHub isn’t connected yet.' }),
  ).toBeAttached();
});

test('authorizing comes back linked, with every account and its install state', async () => {
  await ConnectStep.accounts()
    .getByRole('link', { name: 'Connect GitHub' })
    .click();

  await expect(page).toHaveURL('/setup/github');
  await expect(
    page.getByRole('status').filter({ hasText: 'GitHub is connected.' }),
  ).toBeVisible();
  await expect(ConnectStep.accounts().getByRole('listitem')).toHaveCount(5);
  await expect(ConnectStep.row('ada')).toContainText('Personal account');
  await expect(ConnectStep.row('acme-labs')).toContainText(
    'Organisation · you’re an owner',
  );
  await expect(ConnectStep.row('acme-labs')).toContainText('Installed');
  await expect(ConnectStep.row('acme-labs')).toContainText(
    '3 selected repositories',
  );
  await expect(ConnectStep.row('night-shift')).toContainText(
    'Organisation · you’re a member',
  );
  await expect(ConnectStep.row('old-co')).toContainText('Suspended');
  await expect(ConnectStep.row('rate-limited')).toContainText(
    'Installed · details missing',
  );
  await expect(ConnectStep.row('rate-limited')).toContainText('RL');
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
  await expect(ConnectStep.row('ada')).toContainText('All repositories (12)');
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
  await ConnectStep.scenario('failing');
  await page.reload();

  await expect(
    page
      .getByRole('region', { name: 'GitHub accounts' })
      .getByText(/couldn’t load your GitHub accounts/u),
  ).toBeVisible();
  await ConnectStep.scenario('linked');
  await page.getByRole('button', { name: 'Try again' }).click();

  await expect(ConnectStep.accounts().getByRole('listitem')).toHaveCount(5);
  await expect(ConnectStep.accounts()).toBeFocused();
});

test('coming back to the tab refreshes the list quietly', async () => {
  const refresh = async (status: number): Promise<void> => {
    const answered = page.waitForResponse(
      (response) =>
        response.url().includes('/integrations/github/accounts') &&
        response.status() === status,
    );
    await page.evaluate(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await answered;
  };

  await ConnectStep.scenario('failing');
  await refresh(502);
  await expect(ConnectStep.accounts().getByRole('listitem')).toHaveCount(5);
  await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(0);
  await expect(page.getByText(/couldn’t load/u)).toHaveCount(0);

  await ConnectStep.scenario('linked');
  await page.request.get(
    `${missionControl}/integrations/github/__stub/install?login=night-shift`,
    { maxRedirects: 0 },
  );
  await refresh(200);
  await expect(ConnectStep.row('night-shift')).toContainText(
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
  await expect(ConnectStep.row('globex')).toContainText('Organisation');
  await page.getByRole('link', { name: 'Request install globex' }).click();

  await expect(page).toHaveURL('/setup/github');
  await expect(
    page.getByRole('status').filter({ hasText: /^Request sent\./u }),
  ).toBeVisible();
  await expect(ConnectStep.row('globex')).toContainText(
    'Install requested · pending',
  );
  await expect(ConnectStep.row('globex').getByRole('link')).toHaveCount(0);

  await page.request.get(
    `${missionControl}/integrations/github/__stub/install?login=globex`,
    { maxRedirects: 0 },
  );
  await page.reload();
  await expect(ConnectStep.row('globex')).toContainText('Installed');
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

  await expect(ConnectStep.row('rate-limited')).toContainText(
    'All repositories (12)',
  );
  await expect(
    page.getByRole('status').filter({ hasText: /^7 GitHub accounts,/u }),
  ).toBeAttached();
  const answered = page.waitForResponse((response) =>
    response.url().includes('/accounts/lookup'),
  );
  release();
  await answered;
  await page.unroute('**/integrations/github/accounts/lookup*');
});

test('no organisation lookups run when the list isn’t linked', async () => {
  await expect(ConnectStep.row('initech')).toBeVisible();
  await ConnectStep.scenario('authorize');
  let lookups = 0;
  await page.route('**/integrations/github/accounts/lookup*', async (route) => {
    lookups += 1;
    await route.continue();
  });
  const answered = page.waitForResponse(
    (response) =>
      /\/integrations\/github\/accounts\?/u.test(response.url()) &&
      response.status() === 200,
  );

  await page.evaluate(() => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await answered;

  await expect(
    ConnectStep.accounts().getByRole('link', { name: 'Connect GitHub' }),
  ).toBeVisible();
  await expect(
    page.waitForRequest('**/integrations/github/accounts/lookup*', {
      timeout: 1000,
    }),
  ).rejects.toThrow();
  expect(lookups).toBe(0);
  await page.unroute('**/integrations/github/accounts/lookup*');
  await ConnectStep.scenario('linked');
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
