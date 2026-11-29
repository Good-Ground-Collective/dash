import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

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
});

test('Settings › Connections adds an account and comes back to Settings', async () => {
  await page.request.post(
    `${missionControl}/integrations/github/__stub/feed?name=populated`,
  );
  await page.goto('/settings/github');
  const connections = page.getByRole('region', { name: 'Connections' });
  const addAnother = connections.getByRole('link', {
    name: 'Add another account',
  });
  await expect(addAnother).toHaveAttribute(
    'href',
    /returnTo=%2Fsettings%2Fgithub/u,
  );

  await addAnother.click();

  await expect(page).toHaveURL('/settings/github');
  await expect(
    page.getByRole('status').filter({
      hasText:
        'Request sent. The account appears here once an owner installs the app.',
    }),
  ).toBeVisible();
  await page.reload();
  await expect(page.getByText('Request sent.')).toHaveCount(0);
});

test('Settings › Connections announces a failed trip to GitHub as an alert', async () => {
  await page.goto(
    '/settings/github?connect=error&provider=github&reason=denied',
  );

  await expect(page).toHaveURL('/settings/github');
  await expect(
    page
      .getByRole('alert')
      .filter({ hasText: 'GitHub access wasn’t granted.' }),
  ).toBeVisible();
});
