import { expect, type Locator, type Page, test } from '@playwright/test';
import { z } from 'zod';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });
const sentTokensSchema = z.object({ tokens: z.array(z.string()) });
const changesSchema = z.object({ changes: z.array(z.string()) });

const goodToken = 'synthetic-token-abcd';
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
});

/** The Settings › Jira page as a person adding their sites sees it. */
class Settings {
  static async open(): Promise<void> {
    await page.goto('/settings/integrations/jira');
    await expect(Settings.panel()).toBeVisible();
    await expect(Settings.addButton()).toBeEnabled();
  }

  static panel(): Locator {
    return page.getByRole('region', { name: 'Sites', exact: true });
  }

  static sites(): Locator {
    return Settings.panel()
      .getByRole('list', { name: 'Jira sites' })
      .getByRole('listitem');
  }

  static addButton(): Locator {
    return Settings.panel().getByRole('button', { name: 'Add site' });
  }

  static async add(props: {
    site: string;
    email?: string;
    token: string;
  }): Promise<void> {
    await Settings.panel().getByLabel('Site', { exact: true }).fill(props.site);
    await Settings.panel()
      .getByLabel('Atlassian email')
      .fill(props.email ?? 'dev@example.com');
    await Settings.panel().getByLabel('API token').fill(props.token);
    await Settings.addButton().click();
  }

  static webhooks(): Locator {
    return page.getByRole('region', { name: 'Webhooks', exact: true });
  }

  static webhook(site: string): Locator {
    return Settings.webhooks()
      .getByRole('list', { name: 'Jira webhooks' })
      .getByRole('listitem')
      .filter({ hasText: site });
  }

  static async changes(): Promise<string[]> {
    const response = await page.request.get(
      `${missionControl}/__stub/jira-webhooks`,
    );
    return changesSchema.parse(await response.json()).changes;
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
      `${missionControl}/__stub/jira-sites`,
    );
    return sentTokensSchema.parse(await response.json()).tokens;
  }

  /** Every control in the panel is at least 44 px tall, the tap target. */
  static async assertTapTargets(): Promise<void> {
    const controls = page
      .locator('section', { has: page.getByRole('heading', { level: 2 }) })
      .locator('a, button, input:not([type="hidden"])');
    for (const control of await controls.all()) {
      const box = await control.boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
    }
  }
}

test('the Jira section is in the Settings sidebar and starts with no sites and a link to Atlassian’s token page', async () => {
  await Settings.open();

  await expect(
    page
      .getByRole('navigation', { name: 'Settings sections' })
      .getByRole('link', { name: 'Jira', exact: true }),
  ).toHaveAttribute('aria-current', 'page');
  await expect(Settings.panel()).toContainText('No Jira sites are connected');
  await expect(
    Settings.panel().getByRole('link', {
      name: /Create an API token on Atlassian/u,
    }),
  ).toHaveAttribute(
    'href',
    'https://id.atlassian.com/manage-profile/security/api-tokens',
  );
});

test('adding a site lists it with the account name and the last four characters of the token, never the token', async () => {
  await Settings.open();

  await Settings.add({ site: 'example-synthetic', token: goodToken });

  await expect(Settings.sites()).toHaveCount(1);
  await expect(Settings.sites().first()).toContainText(
    'example-synthetic.atlassian.net',
  );
  await expect(Settings.sites().first()).toContainText('Dev Example');
  await expect(Settings.sites().first()).toContainText('token ending abcd');
  await expect(Settings.sites().first()).toContainText('Checked');
  await expect(
    Settings.sites().first().locator('[data-part="connection-pill"]'),
  ).toHaveText('Connected');
  await expect(
    Settings.panel().getByRole('status').filter({ hasText: 'Added' }),
  ).toBeVisible();
  await expect(Settings.panel().getByLabel('API token')).toHaveValue('');
  expect(await page.content()).not.toContain(goodToken);

  await page.reload();
  await expect(Settings.sites()).toHaveCount(1);
  expect(await page.content()).not.toContain(goodToken);
});

test('adds a second site beside the first', async () => {
  await Settings.open();

  await Settings.add({
    site: 'https://second-synthetic.atlassian.net/jira',
    token: 'second-synthetic-token-wxyz',
  });

  await expect(Settings.sites()).toHaveCount(2);
  await expect(Settings.sites().nth(1)).toContainText('token ending wxyz');
});

test('a refused site is announced as an alert with a message for each reason and adds nothing', async () => {
  await Settings.open();
  const alert = Settings.panel().getByRole('alert');

  await Settings.add({ site: 'other-synthetic', token: 'revoked-token-1234' });
  await expect(alert).toContainText('classic API token');
  await expect(alert).toContainText('scopes');
  await expect(Settings.panel().getByLabel('API token')).toHaveAttribute(
    'aria-invalid',
    'true',
  );

  await Settings.add({ site: 'other-synthetic', token: 'nosite-token-1234' });
  await expect(alert).toContainText('couldn’t find an Atlassian site');

  await Settings.add({ site: 'other-synthetic', token: 'nojira-token-1234' });
  await expect(alert).toContainText('no Jira access');

  await Settings.add({ site: 'other-synthetic', token: 'down-token-1234' });
  await expect(alert).toContainText('Atlassian didn’t answer');
  for (const field of ['Site', 'Atlassian email', 'API token']) {
    await expect(
      Settings.panel().getByLabel(field, { exact: true }),
    ).not.toHaveAttribute('aria-invalid', 'true');
  }

  await expect(Settings.sites()).toHaveCount(2);
  expect(await Settings.sentTokens()).toContain('revoked-token-1234');
});

test('removing a site asks first, then drops it', async () => {
  await Settings.open();
  const first = Settings.sites().first();

  await first.getByRole('button', { name: /^Remove site/u }).click();
  await first.getByRole('button', { name: /^Keep/u }).click();
  await expect(Settings.sites()).toHaveCount(2);

  await first.getByRole('button', { name: /^Remove site/u }).click();
  await first
    .getByRole('button', { name: /^Remove example-synthetic/u })
    .click();

  await expect(Settings.sites()).toHaveCount(1);
  await expect(Settings.panel()).not.toContainText(
    'example-synthetic.atlassian.net',
  );
});

test('registering a webhook turns its row to Receiving, and rotating keeps it so', async () => {
  await Settings.open();
  const row = Settings.webhook('second-synthetic.atlassian.net');
  const pill = row.locator('[data-part="connection-pill"]');
  await expect(pill).toHaveText('Not registered');
  await expect(row).toContainText('Polling every 5 min');

  await row.getByRole('button', { name: /^Register/u }).click();

  await expect(pill).toHaveText('Receiving');
  await expect(row).toContainText('No deliveries yet');

  await page.request.post(`${missionControl}/__stub/jira-webhooks/deliver`);
  await page.reload();
  await expect(row).toContainText('Last delivery 5 minutes ago');

  await row.getByRole('button', { name: /^Rotate secret/u }).click();

  await expect
    .poll(async () => Settings.changes())
    .toEqual(['register', 'rotate']);
  await expect(pill).toHaveText('Receiving');
  await expect(
    row.getByRole('button', { name: /^Rotate secret/u }),
  ).toBeEnabled();
});

test('a site added or removed gains or loses its webhook row without a reload', async () => {
  await Settings.open();

  await Settings.add({ site: 'third-synthetic', token: goodToken });
  await expect(Settings.webhook('third-synthetic.atlassian.net')).toContainText(
    'Not registered',
  );

  const added = Settings.sites().last();
  await added.getByRole('button', { name: /^Remove site/u }).click();
  await added.getByRole('button', { name: /^Remove third-synthetic/u }).click();
  await expect(Settings.webhook('third-synthetic')).toHaveCount(0);
});

for (const refusal of [
  { token: 'notadmin-token-1234', pill: 'Needs Jira admin' },
  { token: 'stale-token-1234', pill: 'Credentials rejected' },
]) {
  test(`a webhook change Jira refuses shows the pill ${refusal.pill}`, async () => {
    await Settings.open();
    const site = `${refusal.token.split('-')[0]}-synthetic`;
    await Settings.add({ site, token: refusal.token });
    const row = Settings.webhook(`${site}.atlassian.net`);

    await row.getByRole('button', { name: /^Register/u }).click();

    await expect(row.locator('[data-part="connection-pill"]')).toHaveText(
      refusal.pill,
    );
    await expect(row.getByRole('button', { name: /^Register/u })).toBeEnabled();
  });
}

test('without JavaScript a submit never sends the token anywhere', async ({
  browser,
  baseURL,
}) => {
  const fakeToken = 'synthetic-noscript-token-0000';
  const context = await browser.newContext({
    baseURL: baseURL ?? '',
    javaScriptEnabled: false,
    storageState: await page.context().storageState(),
  });
  const bare = await context.newPage();
  await bare.goto('/settings/integrations/jira');
  const panel = bare.getByRole('region', { name: 'Sites', exact: true });
  const field = panel.getByLabel('API token');
  const button = panel.getByRole('button', { name: 'Add site' });
  const before = bare.url();

  await panel.getByLabel('Site', { exact: true }).fill('noscript-synthetic');
  await panel.getByLabel('Atlassian email').fill('dev@example.com');
  await field.fill(fakeToken);
  await expect(button).toBeDisabled();
  await field.press('Enter');
  await button.click({ force: true });
  await bare.waitForTimeout(500);

  expect(bare.url()).toBe(before);
  expect(bare.url()).not.toContain(fakeToken);
  expect(await Settings.sentTokens()).not.toContain(fakeToken);
  await context.close();
});

for (const mode of ['light', 'dark'] as const) {
  test(`at 390 px in ${mode} mode the page does not scroll sideways and every control is a 44 px target`, async ({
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
      site: `mobile-${mode}-synthetic`,
      token: `mobile-token-${mode}-abcd`,
    });
    await expect(Settings.sites().last()).toContainText(
      `mobile-${mode}-synthetic.atlassian.net`,
    );
    await Settings.add({
      site: 'mobile-synthetic',
      token: 'revoked-token-1234',
    });
    await expect(Settings.panel().getByRole('alert')).toContainText(
      'rejected that email and token',
    );
    await Settings.sites()
      .last()
      .getByRole('button', { name: /^Remove site/u })
      .click();

    expect(await Settings.overflow()).toBeLessThanOrEqual(0);
    await Settings.assertTapTargets();

    page = original;
    await context.close();
  });
}
