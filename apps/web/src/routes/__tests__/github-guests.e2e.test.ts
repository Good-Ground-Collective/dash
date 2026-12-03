import { expect, type Locator, type Page, test } from '@playwright/test';
import { z } from 'zod';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });
const sentTokensSchema = z.object({ tokens: z.array(z.string()) });

const goodToken = 'ghp_synthetic_read_only_wxyz';
const mobile = { width: 390, height: 844 };

test.describe.configure({ mode: 'serial' });

let page: Page;
let missionControl = '';

test.beforeAll(async ({ browser, baseURL }, testInfo) => {
  missionControl = projectSettingsSchema.parse(
    testInfo.project.metadata,
  ).missionControlUrl;
  page = await browser.newPage({ baseURL: baseURL ?? '' });
  await page.request.post(`${missionControl}/api/auth/__stub/reset`);
  await page.request.post(`${missionControl}/api/auth/__stub/sign-in`);
  await page.request.post(
    `${missionControl}/integrations/github/__stub/scenario?name=linked`,
  );
  await page.request.post(
    `${missionControl}/integrations/github/__stub/feed?name=populated`,
  );
});

/** Settings › GitHub as a person adding guest access to an organization sees it. */
class Settings {
  static async open(): Promise<void> {
    await page.goto('/settings/github');
    await expect(Settings.section()).toBeVisible();
    await expect(Settings.addButton()).toBeEnabled();
  }

  static section(): Locator {
    return page.getByRole('region', { name: 'Guest access' });
  }

  static guests(): Locator {
    return Settings.section()
      .getByRole('list', { name: 'Guest organizations' })
      .getByRole('listitem');
  }

  static addButton(): Locator {
    return Settings.section().getByRole('button', { name: 'Add token' });
  }

  static async add(props: {
    organization: string;
    token: string;
  }): Promise<void> {
    await Settings.section()
      .getByLabel('Organization', { exact: true })
      .fill(props.organization);
    await Settings.section()
      .getByLabel('Token', { exact: true })
      .fill(props.token);
    await Settings.addButton().click();
  }

  static async overflow(): Promise<number> {
    return page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );
  }

  static async sentTokens(): Promise<string[]> {
    const response = await page.request.get(
      `${missionControl}/__stub/github-guests`,
    );
    return sentTokensSchema.parse(await response.json()).tokens;
  }

  /** Every control in the section is at least 44 px tall, the tap target. */
  static async assertTapTargets(): Promise<void> {
    const controls = Settings.section().locator(
      'a, button, input:not([type="hidden"])',
    );
    for (const control of await controls.all()) {
      const box = await control.boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
    }
  }
}

test('Settings › GitHub offers guest access instead of saying it is on its way', async () => {
  await Settings.open();

  await expect(page.getByText('is on its way')).toHaveCount(0);
  await expect(Settings.section()).toContainText(
    'No organizations are connected with a token yet.',
  );
  await expect(
    Settings.section().getByRole('link', {
      name: /Create a classic token on GitHub/u,
    }),
  ).toHaveAttribute(
    'href',
    'https://github.com/settings/tokens/new?scopes=repo,read:org&description=Dash',
  );
  const scopes = Settings.section().getByRole('list', {
    name: 'Scopes the token needs',
  });
  await expect(scopes).toContainText('repo');
  await expect(scopes).toContainText('read:org');
  await expect(Settings.section()).toContainText('single sign-on');
  await expect(Settings.section()).not.toContainText('Dash only ever reads');
});

test('a token with extra scopes is added with a warning naming them', async () => {
  await Settings.open();

  await Settings.add({
    organization: 'acme-extras',
    token: 'ghp_broad_token_0001',
  });

  await expect(
    Settings.section().getByRole('status').filter({ hasText: 'workflow' }),
  ).toBeVisible();
  await Settings.guests()
    .filter({ hasText: 'acme-extras' })
    .getByRole('button', { name: /^Remove token/u })
    .click();
  await Settings.guests()
    .filter({ hasText: 'acme-extras' })
    .getByRole('button', { name: /^Remove acme-extras/u })
    .click();
});

test('a fine-grained guest kept from before says to replace it with a classic token', async () => {
  await Settings.open();

  await Settings.add({
    organization: 'acme-legacy',
    token: 'github_pat_legacy_token_0001',
  });

  await expect(
    Settings.guests()
      .filter({ hasText: 'acme-legacy' })
      .locator('[data-replace-token]'),
  ).toHaveText('Replace with a classic token to see checks');
  await expect(
    Settings.guests()
      .filter({ hasText: 'acme-widgets' })
      .locator('[data-replace-token]'),
  ).toHaveCount(0);
  await Settings.guests()
    .filter({ hasText: 'acme-legacy' })
    .getByRole('button', { name: /^Remove token/u })
    .click();
  await Settings.guests()
    .filter({ hasText: 'acme-legacy' })
    .getByRole('button', { name: /^Remove acme-legacy/u })
    .click();
});

test('adding a token lists the organization with the account and the last four characters, never the token', async () => {
  await Settings.open();

  await Settings.add({ organization: 'acme-widgets', token: goodToken });

  await expect(Settings.guests()).toHaveCount(1);
  await expect(Settings.guests().first()).toContainText('acme-widgets');
  await expect(Settings.guests().first()).toContainText('As ada-example');
  await expect(Settings.guests().first()).toContainText('token ending wxyz');
  await expect(
    Settings.section().getByRole('status').filter({ hasText: 'Added' }),
  ).toBeVisible();
  await expect(
    Settings.section().getByLabel('Token', { exact: true }),
  ).toHaveValue('');
  await expect(Settings.guests().first().locator('[data-expiry]')).toHaveCount(
    0,
  );
  expect(await page.content()).not.toContain(goodToken);

  await page.reload();
  await expect(Settings.guests()).toHaveCount(1);
  expect(await page.content()).not.toContain(goodToken);
});

test('a token that expires within 14 days shows a warning, and an expired one says it no longer works', async () => {
  await Settings.open();

  await Settings.add({
    organization: 'acme-gadgets',
    token: 'ghp_expires_soon_abcd',
  });
  await expect(Settings.guests()).toHaveCount(2);
  await Settings.add({
    organization: 'acme-gizmos',
    token: 'ghp_lapsed_token_efgh',
  });

  await expect(Settings.guests()).toHaveCount(3);
  await expect(
    Settings.guests()
      .filter({ hasText: 'acme-gadgets' })
      .locator('[data-expiry="soon"]'),
  ).toContainText('This token expires in 9 days.');
  await expect(
    Settings.guests()
      .filter({ hasText: 'acme-gizmos' })
      .locator('[data-expiry="expired"]'),
  ).toContainText('has expired');
});

test('a refused token is announced as an alert with a message for each reason and adds nothing', async () => {
  await Settings.open();
  const alert = Settings.section().getByRole('alert');

  await Settings.add({
    organization: 'acme-widgets',
    token: 'github_pat_fine_token_0001',
  });
  await expect(alert).toContainText('needs a classic personal access token');
  await expect(
    Settings.section().getByLabel('Token', { exact: true }),
  ).toHaveAttribute('aria-invalid', 'true');

  await Settings.add({
    organization: 'acme-widgets',
    token: 'ghp_noscope_000001',
  });
  await expect(alert).toContainText('lacks the read:org scope');

  await Settings.add({
    organization: 'acme-widgets',
    token: 'ghp_sso_unauthorized_1',
  });
  await expect(alert).toContainText('Authorize this token for acme-widgets');

  await Settings.add({
    organization: 'acme-widgets',
    token: 'ghp_elsewhere_01',
  });
  await expect(alert).toContainText('doesn’t reach private repositories');

  await Settings.add({
    organization: 'acme-widgets',
    token: 'ghp_revoked_0001',
  });
  await expect(alert).toContainText('rejected that token');

  await Settings.add({
    organization: 'acme-widgets',
    token: 'ghp_down_00001',
  });
  await expect(alert).toContainText('GitHub didn’t answer');
  await expect(
    Settings.section().getByLabel('Token', { exact: true }),
  ).not.toHaveAttribute('aria-invalid', 'true');

  await expect(Settings.guests()).toHaveCount(3);
  expect(await Settings.sentTokens()).toContain('github_pat_fine_token_0001');
});

test('removing a token asks first, then drops it', async () => {
  await Settings.open();
  const first = Settings.guests().filter({ hasText: 'acme-gadgets' });

  await first.getByRole('button', { name: /^Remove token/u }).click();
  await first.getByRole('button', { name: /^Keep/u }).click();
  await expect(Settings.guests()).toHaveCount(3);

  await first.getByRole('button', { name: /^Remove token/u }).click();
  await first.getByRole('button', { name: /^Remove acme-gadgets/u }).click();

  await expect(Settings.guests()).toHaveCount(2);
  await expect(Settings.section()).not.toContainText('acme-gadgets');
});

for (const mode of ['light', 'dark'] as const) {
  test(`at 390 px in ${mode} mode the add-token form fits, does not scroll sideways, and every control is a 44 px target`, async ({
    browser,
    baseURL,
  }) => {
    const context = await browser.newContext({
      baseURL: baseURL ?? '',
      viewport: mobile,
      storageState: await page.context().storageState(),
    });
    await context.addCookies([
      { name: 'dash-mode', value: mode, url: baseURL ?? '' },
    ]);
    const original = page;
    page = await context.newPage();

    await Settings.open();
    await expect(page.locator('html')).toHaveAttribute('data-mode', mode);
    await Settings.add({
      organization: `mobile-${mode}-org`,
      token: `ghp_mobile_soon_${mode}`,
    });
    await expect(Settings.guests().last()).toContainText(`mobile-${mode}-org`);
    await expect(
      Settings.guests().last().locator('[data-expiry="soon"]'),
    ).toBeVisible();
    await Settings.add({
      organization: 'mobile-org',
      token: 'ghp_elsewhere_mobile',
    });
    await expect(Settings.section().getByRole('alert')).toContainText(
      'doesn’t reach private repositories',
    );
    await Settings.guests()
      .last()
      .getByRole('button', { name: /^Remove token/u })
      .click();

    expect(await Settings.overflow()).toBeLessThanOrEqual(0);
    await Settings.assertTapTargets();

    page = original;
    await context.close();
  });
}
