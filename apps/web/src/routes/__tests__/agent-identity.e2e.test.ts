import { expect, type Locator, type Page, test } from '@playwright/test';
import { z } from 'zod';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

const profileId = 'a0000000-0000-4000-8000-000000000001';

const fakeKey = [
  '-----BEGIN FAKE KEY-----',
  'synthetic-not-a-key',
  '-----END FAKE KEY-----',
].join('\n');

test.describe.configure({ mode: 'serial' });

let page: Page;
let missionControl = '';

/** The Identity section of one agent's page, as the person sees it. */
class AgentIdentity {
  static async open(): Promise<void> {
    await page.goto(`/settings/agents/${profileId}`);
    await page.waitForLoadState('networkidle');
  }

  static row(name: string): Locator {
    return page
      .getByRole('region', { name: 'Identity' })
      .getByRole('group', { name, exact: true });
  }

  static key(): Locator {
    return page.getByRole('textbox', { name: 'Private key' });
  }

  static async fill(installationId: string): Promise<void> {
    await page.getByLabel('App id').fill('1234');
    await page.getByLabel('Slug').fill('night-shift');
    await page.getByLabel('Installation id').fill(installationId);
    await AgentIdentity.key().fill(fakeKey);
  }

  /** Submits the open form and answers with what the action sent back to the page. */
  static async submit(label: 'Connect' | 'Replace'): Promise<string> {
    const answered = page.waitForResponse((response) =>
      response.url().includes('connectGithubApp'),
    );
    await page
      .getByRole('form', { name: 'GitHub App' })
      .getByRole('button', { name: label })
      .click();
    return (await answered).text();
  }

  static async seedConnected(): Promise<void> {
    const reply = await page.request.put(
      `${missionControl}/api/agent-profiles/${profileId}/github-app`,
      {
        data: {
          appId: '1234',
          slug: 'night-shift',
          installationId: '5678',
          privateKey: fakeKey,
        },
      },
    );
    expect(reply.status()).toBe(200);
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
  await page.request.post(`${missionControl}/api/auth/__stub/reset`);
  await page.request.post(`${missionControl}/api/auth/__stub/sign-in`);
  const created = await page.request.post(
    `${missionControl}/api/agent-profiles`,
    { data: { name: 'Night shift' } },
  );
  expect(created.status()).toBe(201);
});

test('an agent with no App offers Connect, and Jira with no sites is not connected', async () => {
  await AgentIdentity.open();

  const github = AgentIdentity.row('GitHub App');
  await expect(github).toContainText('Not connected');
  await expect(github.getByRole('button', { name: 'Connect' })).toBeVisible();

  const jira = AgentIdentity.row('Jira');
  await expect(jira).toContainText('Not connected');
  await expect(jira.getByRole('link', { name: 'Jira settings' })).toBeVisible();
});

test('each Jira site has a row saying what agents use on it', async () => {
  await page.request.post(`${missionControl}/api/jira/sites`, {
    data: {
      site: 'example-synthetic',
      email: 'dev@example.com',
      token: 'synthetic-token',
    },
  });
  await page.request.post(`${missionControl}/__stub/jira-agent-access`, {
    data: {
      sites: [
        {
          site: 'example-synthetic.atlassian.net',
          installed: true,
          connection: { missingPermissions: ['add-comments'] },
        },
      ],
    },
  });
  await AgentIdentity.open();

  const jira = AgentIdentity.row('Jira, example-synthetic.atlassian.net');
  await expect(jira).toContainText('Agents use the Dash app.');
  await expect(jira).toContainText('Lacks Add Comments');
  await expect(jira).toContainText('Lacks permissions');
  await expect(
    jira.getByRole('link', { name: /^Jira settings/u }),
  ).toHaveAttribute('href', '/settings/integrations/jira');
});

test('an older Mission Control leaves Jira off the agent page', async () => {
  await page.request.post(`${missionControl}/__stub/jira-agent-access`, {
    data: { older: true },
  });
  await AgentIdentity.open();

  await expect(AgentIdentity.row('GitHub App')).toBeVisible();
  await expect(AgentIdentity.row('Jira')).toHaveCount(0);
});

test('an App is connected, and the key never comes back', async () => {
  await AgentIdentity.open();
  const github = AgentIdentity.row('GitHub App');
  await github.getByRole('button', { name: 'Connect' }).click();
  await AgentIdentity.fill('5678');

  const answer = await AgentIdentity.submit('Connect');

  expect(answer).not.toContain('synthetic-not-a-key');
  await expect(github).toContainText('night-shift[bot]');
  await expect(github).toContainText('Installation 5678');
  await expect(github).toContainText('Connected');
  await expect(page.getByRole('form', { name: 'GitHub App' })).toHaveCount(0);
  await expect(github.getByRole('button', { name: 'Replace' })).toBeVisible();
  await expect(
    github.getByRole('button', { name: 'Disconnect' }),
  ).toBeVisible();
  expect(await page.content()).not.toContain('synthetic-not-a-key');
});

test('a refused App names the missing permissions and clears the key', async () => {
  await AgentIdentity.open();
  const github = AgentIdentity.row('GitHub App');
  await github.getByRole('button', { name: 'Connect' }).click();
  await AgentIdentity.fill('403');

  const answer = await AgentIdentity.submit('Connect');

  expect(answer).not.toContain('synthetic-not-a-key');
  const refusal = page.getByRole('alert');
  await expect(refusal).toContainText('Missing permissions');
  await expect(refusal.getByRole('listitem')).toHaveText([
    'issues (write)',
    'pull_requests (write)',
  ]);
  await expect(AgentIdentity.key()).toHaveValue('');
  await expect(page.getByLabel('Installation id')).toHaveValue('403');
  await expect(github).toContainText('Not connected');

  await page.getByRole('button', { name: 'Cancel' }).click();
  await github.getByRole('button', { name: 'Connect' }).click();
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('a broken App says so, and a key file replaces it', async () => {
  await AgentIdentity.seedConnected();
  await page.request.post(
    `${missionControl}/api/agent-profiles/${profileId}/break-github-app`,
  );
  await AgentIdentity.open();
  const github = AgentIdentity.row('GitHub App');
  await expect(github).toContainText('Broken');

  await github.getByRole('button', { name: 'Replace' }).click();
  await expect(page.getByLabel('Slug')).toHaveValue('night-shift');
  await page.getByLabel('Key file').setInputFiles({
    name: 'night-shift.pem',
    mimeType: 'application/x-pem-file',
    buffer: Buffer.from(fakeKey),
  });
  await expect(AgentIdentity.key()).toHaveValue(fakeKey);

  await AgentIdentity.submit('Replace');

  await expect(github).toContainText('Connected');
  await expect(github).not.toContainText('Broken');
});

test('disconnecting asks first', async () => {
  await AgentIdentity.seedConnected();
  await AgentIdentity.open();
  const github = AgentIdentity.row('GitHub App');

  await github.getByRole('button', { name: 'Disconnect' }).click();
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: 'Cancel' })
    .click();
  await expect(github).toContainText('night-shift[bot]');

  await github.getByRole('button', { name: 'Disconnect' }).click();
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: 'Disconnect' })
    .click();

  await expect(github).toContainText('Not connected');
  await expect(github).not.toContainText('night-shift[bot]');
});

test('at 390 px the section and its form do not scroll sideways', async () => {
  await AgentIdentity.seedConnected();
  await page.setViewportSize({ width: 390, height: 844 });
  await AgentIdentity.open();
  await AgentIdentity.row('GitHub App')
    .getByRole('button', { name: 'Replace' })
    .click();

  const overflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});
