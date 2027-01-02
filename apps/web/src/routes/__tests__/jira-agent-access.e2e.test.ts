import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { JiraAgentAccessPage } from '#support/jira/jira-agent-access-page.ts';
import { JiraAgentAccessScenarios } from '#support/jira/jira-agent-access-scenarios.ts';
import { desktop, phone, TapTargets } from '#support/layout/tap-targets.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });
const secret = 'synthetic-client-secret';

test.describe.configure({ mode: 'serial' });

let page: Page;
let missionControl = '';
let settings: JiraAgentAccessPage;

test.beforeAll(async ({ browser, baseURL }, testInfo) => {
  missionControl = projectSettingsSchema.parse(
    testInfo.project.metadata,
  ).missionControlUrl;
  page = await browser.newPage({ baseURL: baseURL ?? '' });
  settings = new JiraAgentAccessPage({ page, missionControl });
});

test.beforeEach(async () => {
  await page.setViewportSize(desktop);
  await page.emulateMedia({ colorScheme: 'light' });
  await settings.signIn();
});

for (const viewport of [phone, desktop]) {
  for (const colorScheme of ['light', 'dark'] as const) {
    test(`every state, as an owner and a member, at ${viewport.width} px in ${colorScheme}`, async () => {
      await page.setViewportSize(viewport);
      await page.emulateMedia({ colorScheme });
      await settings.arrange({
        sites: JiraAgentAccessScenarios.CONNECTED,
        scenario: JiraAgentAccessScenarios.EVERY_STATE,
      });

      for (const role of ['owner', 'member'] as const) {
        await settings.open(role);
        for (const [site, pills] of Object.entries(
          JiraAgentAccessScenarios.PILLS,
        )) {
          await settings.expectPills(site, pills);
        }
        await settings.expectNoSidewaysScroll();
        const controls = settings.panel().locator('button, a, input');
        if (role === 'member') await expect(controls).toHaveCount(0);
        else if (viewport === phone) {
          for (const control of await controls.all()) {
            await TapTargets.expectTallEnough(control);
          }
        }
      }
    });
  }
}

test('each site says what agents use and what is wrong', async () => {
  await settings.arrange({
    sites: JiraAgentAccessScenarios.CONNECTED,
    scenario: JiraAgentAccessScenarios.EVERY_STATE,
  });
  await settings.open();

  await expect(settings.site('healthy')).toContainText(
    'Agents use the Dash app.',
  );
  await expect(settings.site('removed')).toContainText(
    'Agents use the service account.',
  );
  await expect(settings.site('bare')).toContainText(
    'Agents can’t use this site.',
  );
  await expect(settings.site('gone')).toContainText(
    'This site is no longer connected.',
  );
  await expect(settings.row('lacking', 'Dash app')).toContainText(
    'Lacks Browse Projects, Modify Reporter',
  );
  await expect(settings.row('lacking', 'Service account')).toContainText(
    'The account can’t reach the site.',
  );
  await expect(settings.row('expired', 'Service account')).toContainText(
    'Dash can’t read the stored secret.',
  );
  await expect(settings.site('gone').getByRole('button')).toHaveText([
    /Disconnect/u,
    /Remove/u,
  ]);
});

test('an installed app is connected, and checked again when it lacks', async () => {
  await settings.arrange({
    sites: JiraAgentAccessScenarios.CONNECTED,
    scenario: JiraAgentAccessScenarios.EVERY_STATE,
  });
  await settings.open();

  await settings
    .site('installed')
    .getByRole('button', { name: /^Connect/u })
    .click();
  await expect(settings.pill('installed', 'Dash app')).toHaveText('Connected');
  await expect(settings.site('installed')).toContainText(
    'Agents use the Dash app.',
  );
  await expect(
    settings.row('installed', 'Dash app').getByRole('button'),
  ).toBeFocused();

  await settings
    .row('lacking', 'Dash app')
    .getByRole('button', { name: /^Check again/u })
    .click();
  await expect(settings.pill('lacking', 'Dash app')).toHaveText('Connected');
});

test('an app that isn’t installed gets a link only when there is one', async () => {
  const installUrl = JiraAgentAccessScenarios.INSTALL_URL;
  await settings.arrange({ sites: ['bare'], scenario: { installUrl } });
  await settings.open();
  const install = settings.site('bare').getByRole('link', {
    name: 'Install the Dash app on bare.atlassian.net (opens Atlassian)',
  });

  await expect(install).toHaveAttribute('href', installUrl);
  await expect(install).toHaveAttribute('target', '_blank');
  await expect(install).toHaveAttribute('rel', 'noreferrer');

  await settings.arrange({ sites: [] });
  await settings.open();
  await expect(settings.pill('bare', 'Dash app')).toHaveText('Not installed');
  await expect(settings.row('bare', 'Dash app').getByRole('link')).toHaveCount(
    0,
  );
});

test('a refusal to connect shows under the app’s row', async () => {
  await settings.arrange({
    sites: ['installed'],
    scenario: {
      notAdmin: true,
      sites: [{ site: 'installed.atlassian.net', installed: true }],
    },
  });
  await settings.open();

  await settings
    .site('installed')
    .getByRole('button', { name: /^Connect/u })
    .click();

  await expect(
    settings.row('installed', 'Dash app').getByRole('alert'),
  ).toContainText('isn’t an admin');
});

test('a service account is added after a refusal, then replaced, and its secret never comes back', async () => {
  await settings.arrange({ sites: ['bare'] });
  await settings.open();
  const row = settings.row('bare', 'Service account');

  await row.getByRole('button', { name: /^Add/u }).click();
  await expect(row.getByLabel('Client ID')).toBeFocused();
  await settings.fill('bare', 'synthetic-refused-secret');
  await row.getByRole('button', { name: /^Add/u }).click();

  await expect(row.getByRole('alert')).toHaveText(
    'Atlassian refused that client ID and secret.',
  );
  await expect(row.getByLabel('Client secret')).toHaveValue('');
  await expect(row.getByLabel('Client ID')).toHaveValue('synthetic-client');
  expect(await page.content()).not.toContain('synthetic-refused-secret');

  await row.getByLabel('Client secret').fill(secret);
  await row.getByRole('button', { name: /^Add/u }).click();

  await expect(settings.pill('bare', 'Service account')).toHaveText(
    'Connected',
  );
  await expect(row.getByRole('form')).toHaveCount(0);
  await expect(row.getByRole('button', { name: /^Replace/u })).toBeFocused();

  await row.getByRole('button', { name: /^Replace/u }).click();
  await expect(row.getByLabel('Client ID')).toHaveValue('synthetic-client');
  await row.getByRole('button', { name: /^Cancel/u }).click();
  await expect(row.getByRole('button', { name: /^Replace/u })).toBeFocused();

  await row.getByRole('button', { name: /^Replace/u }).click();
  await settings.fill('bare', `${secret}-2`);
  await row.getByRole('button', { name: /^Replace/u }).click();
  await expect(row.getByRole('form')).toHaveCount(0);

  expect((await settings.sent()).secrets).toEqual([
    'synthetic-refused-secret',
    secret,
    `${secret}-2`,
  ]);
  expect(await page.content()).not.toContain(secret);
});

test('a broken service account is checked again', async () => {
  await settings.arrange({
    sites: ['bare'],
    scenario: {
      sites: [
        {
          site: 'bare.atlassian.net',
          account: { broken: 'sign-in-refused' },
        },
      ],
    },
  });
  await settings.open();

  await settings
    .row('bare', 'Service account')
    .getByRole('button', { name: /^Check again/u })
    .click();

  await expect(settings.pill('bare', 'Service account')).toHaveText(
    'Connected',
  );
});

for (const [login, action, after] of [
  ['Dash app', 'Disconnect', 'Not connected'],
  ['Service account', 'Remove', 'Not added'],
] as const) {
  test(`${action} asks first and can be cancelled`, async () => {
    await settings.arrange({
      sites: JiraAgentAccessScenarios.CONNECTED,
      scenario: JiraAgentAccessScenarios.EVERY_STATE,
    });
    await settings.open();
    const trigger = settings
      .row('healthy', login)
      .getByRole('button', { name: new RegExp(`^${action}`, 'u') });
    const dialog = page.getByRole('alertdialog');

    await trigger.click();
    await dialog.getByRole('button', { name: 'Keep' }).click();
    await expect(settings.pill('healthy', login)).toHaveText('Connected');
    expect((await settings.sent()).requests).toEqual([]);

    await trigger.click();
    await dialog.getByRole('button', { name: action }).click();
    await expect(settings.pill('healthy', login)).toHaveText(after);
    await expect(page.locator('body')).not.toBeFocused();
  });
}

test('removing the last login of the last site keeps the focus on the page', async () => {
  await settings.arrange({
    sites: [],
    scenario: { sites: [{ site: 'gone.atlassian.net', connection: {} }] },
  });
  await settings.open();

  await settings
    .site('gone')
    .getByRole('button', { name: /^Disconnect/u })
    .click();
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: 'Disconnect' })
    .click();

  await expect(settings.panel()).toHaveCount(0);
  await expect(page.locator('body')).not.toBeFocused();
  await expect(
    page.getByRole('heading', { name: 'Sites', exact: true }),
  ).toBeFocused();
});

test('the panel reads again when a site is added and when the person comes back', async () => {
  await settings.arrange({ sites: [] });
  await settings.open();
  await expect(settings.panel()).toHaveCount(0);
  const sites = page.getByRole('region', { name: 'Sites', exact: true });

  await sites.getByLabel('Site', { exact: true }).fill('bare');
  await sites.getByLabel('Atlassian email').fill('dev@example.com');
  await sites.getByLabel('API token').fill('synthetic-token');
  await sites.getByRole('button', { name: 'Add site' }).click();
  await expect(settings.pill('bare', 'Dash app')).toHaveText('Not installed');

  await settings.arrange({
    sites: [],
    scenario: {
      sites: [{ site: 'bare.atlassian.net', installed: true }],
    },
  });
  await page.evaluate(() => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect(settings.pill('bare', 'Dash app')).toHaveText('Not connected');
});

test('an older Mission Control leaves the panel out and the page working', async () => {
  await settings.arrange({ sites: ['bare'], scenario: { older: true } });

  await settings.open();

  await expect(page.getByRole('list', { name: 'Jira sites' })).toContainText(
    'bare.atlassian.net',
  );
  await expect(settings.panel()).toHaveCount(0);
});

test('without JavaScript there is no form and nothing is sent', async ({
  browser,
  baseURL,
}) => {
  await settings.arrange({ sites: ['bare'] });
  const context = await browser.newContext({
    baseURL: baseURL ?? '',
    javaScriptEnabled: false,
    storageState: await page.context().storageState(),
  });
  const plain = await context.newPage();

  await plain.goto('/settings/integrations/jira');

  await expect(
    plain.getByRole('heading', { name: 'Sites', exact: true }),
  ).toBeVisible();
  await expect(plain.getByLabel('Client secret')).toHaveCount(0);
  expect((await settings.sent()).requests).toEqual([]);
  await context.close();
});
