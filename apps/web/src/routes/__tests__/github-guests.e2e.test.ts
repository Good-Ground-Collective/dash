import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';

import { GuestsSettingsPage } from './support/github/guests/guests-settings-page.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

const goodToken = 'ghp_synthetic_read_only_wxyz';
const mobile = { width: 390, height: 844 };

test.describe.configure({ mode: 'serial' });

let page: Page;
let settings: GuestsSettingsPage;
let missionControl = '';

test.beforeAll(async ({ browser, baseURL }, testInfo) => {
  missionControl = projectSettingsSchema.parse(
    testInfo.project.metadata,
  ).missionControlUrl;
  page = await browser.newPage({ baseURL: baseURL ?? '' });
  settings = new GuestsSettingsPage({ page, missionControl });
  await page.request.post(`${missionControl}/api/auth/__stub/reset`);
  await page.request.post(`${missionControl}/api/auth/__stub/sign-in`);
  await page.request.post(
    `${missionControl}/integrations/github/__stub/scenario?name=linked`,
  );
  await page.request.post(
    `${missionControl}/integrations/github/__stub/feed?name=populated`,
  );
});

test('Settings › GitHub offers guest access instead of saying it is on its way', async () => {
  await settings.open();

  await expect(page.getByText('is on its way')).toHaveCount(0);
  await expect(settings.section()).toContainText(
    'No organizations are connected with a token yet.',
  );
  await expect(
    settings.section().getByRole('link', {
      name: /Create a classic token on GitHub/u,
    }),
  ).toHaveAttribute(
    'href',
    'https://github.com/settings/tokens/new?scopes=repo,read:org&description=Dash',
  );
  const scopes = settings.section().getByRole('list', {
    name: 'Scopes the token needs',
  });
  await expect(scopes).toContainText('workflow runs on the default branch');
  await expect(scopes).toContainText('read:org');
  await expect(settings.section()).toContainText('single sign-on');
  await expect(settings.section()).not.toContainText('Dash only ever reads');
  await expect(settings.section()).not.toContainText('Dash only reads');
  await expect(settings.section()).not.toContainText(
    'Pull requests: Read and write',
  );
  await expect(settings.section()).toContainText(
    'workflow runs of the repositories your watch rules cover, and posts the reviews you submit',
  );
  await expect(settings.section()).toContainText(
    'keeps each token encrypted and never shows it again',
  );
});

test('a token with extra scopes is added with a warning naming them', async () => {
  await settings.open();

  await settings.add({
    organization: 'acme-extras',
    token: 'ghp_broad_token_0001',
  });

  await expect(
    settings.section().getByRole('status').filter({ hasText: 'workflow' }),
  ).toBeVisible();
  await settings
    .guests()
    .filter({ hasText: 'acme-extras' })
    .getByRole('button', { name: /^Remove token/u })
    .click();
  await settings
    .guests()
    .filter({ hasText: 'acme-extras' })
    .getByRole('button', { name: /^Remove acme-extras/u })
    .click();
});

test('a fine-grained guest kept from before says to replace it with a classic token', async () => {
  await settings.open();

  await settings.add({
    organization: 'acme-legacy',
    token: 'github_pat_legacy_noreviews_0001',
  });

  await expect(
    settings
      .guests()
      .filter({ hasText: 'acme-legacy' })
      .locator('[data-replace-token]'),
  ).toHaveText(
    'Replace with a classic token to see checks. This token can’t post reviews either.',
  );
  await expect(
    settings
      .guests()
      .filter({ hasText: 'acme-legacy' })
      .locator('[data-review-access-missing]'),
  ).toHaveCount(0);
  await expect(
    settings
      .guests()
      .filter({ hasText: 'acme-widgets' })
      .locator('[data-replace-token]'),
  ).toHaveCount(0);
  await settings
    .guests()
    .filter({ hasText: 'acme-legacy' })
    .getByRole('button', { name: /^Remove token/u })
    .click();
  await settings
    .guests()
    .filter({ hasText: 'acme-legacy' })
    .getByRole('button', { name: /^Remove acme-legacy/u })
    .click();
});

test('a fine-grained guest Dash learned can post reviews keeps only the replace notice', async () => {
  await settings.open();

  await settings.add({
    organization: 'acme-granted',
    token: 'github_pat_legacy_granted_0001',
  });

  const row = settings.guests().filter({ hasText: 'acme-granted' });
  await expect(row.locator('[data-replace-token]')).toHaveText(
    'Replace with a classic token to see checks.',
  );
  await expect(row.locator('[data-review-access-missing]')).toHaveCount(0);
  await row.getByRole('button', { name: /^Remove token/u }).click();
  await row.getByRole('button', { name: /^Remove acme-granted/u }).click();
  await expect(row).toHaveCount(0);
});

test('a guest token Dash learned cannot post reviews says how to fix it', async () => {
  await settings.open();

  await settings.add({
    organization: 'acme-noreviews',
    token: 'ghp_noreviews_token_0001',
  });

  const row = settings.guests().filter({ hasText: 'acme-noreviews' });
  await expect(row.locator('[data-review-access-missing]')).toHaveText(
    'This token can’t post reviews. Check it has the repo scope and is authorized for acme-noreviews single sign-on, then remove it here and add it again.',
  );
  await expect(
    settings
      .guests()
      .filter({ hasText: 'acme-widgets' })
      .locator('[data-review-access-missing]'),
  ).toHaveCount(0);
  await row.getByRole('button', { name: /^Remove token/u }).click();
  await row.getByRole('button', { name: /^Remove acme-noreviews/u }).click();
  await expect(row).toHaveCount(0);
});

test('adding a token lists the organization with the account and the last four characters, never the token', async () => {
  await settings.open();

  await settings.add({ organization: 'acme-widgets', token: goodToken });

  await expect(settings.guests()).toHaveCount(1);
  await expect(settings.guests().first()).toContainText('acme-widgets');
  await expect(settings.guests().first()).toContainText('As ada-example');
  await expect(settings.guests().first()).toContainText('token ending wxyz');
  await expect(
    settings.section().getByRole('status').filter({ hasText: 'Added' }),
  ).toBeVisible();
  await expect(
    settings.section().getByLabel('Token', { exact: true }),
  ).toHaveValue('');
  await expect(settings.guests().first().locator('[data-expiry]')).toHaveCount(
    0,
  );
  expect(await page.content()).not.toContain(goodToken);

  await page.reload();
  await expect(settings.guests()).toHaveCount(1);
  expect(await page.content()).not.toContain(goodToken);
});

test('a token that expires within 14 days shows a warning, and an expired one says it no longer works', async () => {
  await settings.open();

  await settings.add({
    organization: 'acme-gadgets',
    token: 'ghp_expires_soon_abcd',
  });
  await expect(settings.guests()).toHaveCount(2);
  await settings.add({
    organization: 'acme-gizmos',
    token: 'ghp_lapsed_token_efgh',
  });

  await expect(settings.guests()).toHaveCount(3);
  await expect(
    settings
      .guests()
      .filter({ hasText: 'acme-gadgets' })
      .locator('[data-expiry="soon"]'),
  ).toContainText('This token expires in 9 days.');
  await expect(
    settings
      .guests()
      .filter({ hasText: 'acme-gizmos' })
      .locator('[data-expiry="expired"]'),
  ).toContainText('has expired');
});

test('a refused token is announced as an alert with a message for each reason and adds nothing', async () => {
  await settings.open();
  const alert = settings.section().getByRole('alert');

  await settings.add({
    organization: 'acme-widgets',
    token: 'github_pat_fine_token_0001',
  });
  await expect(alert).toContainText('needs a classic personal access token');
  await expect(
    settings.section().getByLabel('Token', { exact: true }),
  ).toHaveAttribute('aria-invalid', 'true');

  await settings.add({
    organization: 'acme-widgets',
    token: 'ghp_noscope_000001',
  });
  await expect(alert).toContainText('lacks the read:org scope');

  await settings.add({
    organization: 'acme-widgets',
    token: 'ghp_sso_unauthorized_1',
  });
  await expect(alert).toContainText('Authorize this token for acme-widgets');

  await settings.add({
    organization: 'acme-widgets',
    token: 'ghp_elsewhere_01',
  });
  await expect(alert).toContainText('doesn’t reach private repositories');

  await settings.add({
    organization: 'acme-widgets',
    token: 'ghp_revoked_0001',
  });
  await expect(alert).toContainText('rejected that token');

  await settings.add({
    organization: 'acme-widgets',
    token: 'ghp_down_00001',
  });
  await expect(alert).toContainText('GitHub didn’t answer');
  await expect(
    settings.section().getByLabel('Token', { exact: true }),
  ).not.toHaveAttribute('aria-invalid', 'true');

  await expect(settings.guests()).toHaveCount(3);
  expect(await settings.sentTokens()).toContain('github_pat_fine_token_0001');
});

test('removing a token asks first, then drops it', async () => {
  await settings.open();
  const first = settings.guests().filter({ hasText: 'acme-gadgets' });

  await first.getByRole('button', { name: /^Remove token/u }).click();
  await first.getByRole('button', { name: /^Keep/u }).click();
  await expect(settings.guests()).toHaveCount(3);

  await first.getByRole('button', { name: /^Remove token/u }).click();
  await first.getByRole('button', { name: /^Remove acme-gadgets/u }).click();

  await expect(settings.guests()).toHaveCount(2);
  await expect(settings.section()).not.toContainText('acme-gadgets');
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
    settings = new GuestsSettingsPage({ page, missionControl });

    await settings.open();
    await expect(page.locator('html')).toHaveAttribute('data-mode', mode);
    await settings.add({
      organization: `mobile-${mode}-org`,
      token: `ghp_mobile_soon_${mode}`,
    });
    await expect(settings.guests().last()).toContainText(`mobile-${mode}-org`);
    await expect(
      settings.guests().last().locator('[data-expiry="soon"]'),
    ).toBeVisible();
    await settings.add({
      organization: 'mobile-org',
      token: 'ghp_elsewhere_mobile',
    });
    await expect(settings.section().getByRole('alert')).toContainText(
      'doesn’t reach private repositories',
    );
    await settings
      .guests()
      .last()
      .getByRole('button', { name: /^Remove token/u })
      .click();
    await settings.add({
      organization: 'mobile-noreviews',
      token: 'ghp_noreviews_mobile',
    });
    const missing = settings.guests().last();
    await expect(missing.locator('[data-review-access-missing]')).toBeVisible();

    expect(await settings.overflow()).toBeLessThanOrEqual(0);
    await settings.assertTapTargets();

    page = original;
    settings = new GuestsSettingsPage({ page: original, missionControl });
    await context.close();
  });
}
