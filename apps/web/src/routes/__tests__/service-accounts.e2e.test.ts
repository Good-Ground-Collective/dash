import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { phone, TapTargets } from './support/layout/tap-targets.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

test.describe.configure({ mode: 'serial' });

let page: Page;
let missionControl = '';

test.beforeAll(async ({ browser, baseURL }, testInfo) => {
  const { missionControlUrl } = projectSettingsSchema.parse(
    testInfo.project.metadata,
  );
  missionControl = missionControlUrl;
  const context = await browser.newContext({ baseURL: baseURL ?? '' });
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  await page.request.post(`${missionControlUrl}/api/auth/__stub/reset`);
  await page.request.post(`${missionControlUrl}/api/auth/__stub/sign-in`);
});

test('settings links to an empty service accounts page', async () => {
  await page.goto('/settings');
  await expect(page).toHaveURL('/settings/profile');
  await page
    .getByRole('navigation', { name: 'Settings sections' })
    .getByRole('link', { name: 'Service accounts' })
    .click();

  await expect(page).toHaveURL('/settings/service-accounts');
  await expect(
    page.getByRole('heading', { name: 'No service accounts yet' }),
  ).toBeVisible();
});

test('creating a bench account shows its key once, with a copy button', async () => {
  await page.getByRole('button', { name: 'New service account' }).click();
  await page.getByLabel('Name', { exact: true }).fill('Studio Mac');
  await page.getByLabel('Bench ID').fill('studio-mac');
  await page.getByLabel('What it’s for').fill('The desk machine');
  await page.getByRole('button', { name: 'Create and show key' }).click();

  const key = page.getByLabel('API key');
  await expect(key).toHaveValue(/^dash_dev_/u);
  const secret = await key.inputValue();
  await page.keyboard.press('Escape');
  await expect(key).toBeVisible();
  await page.getByRole('button', { name: 'Copy' }).click();
  await expect(page.getByRole('button', { name: 'Copied' })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    secret,
  );

  await page.getByRole('button', { name: 'I’ve stored it' }).click();
  await expect(page.getByLabel('API key')).toBeHidden();
  const keys = page.getByRole('list', { name: 'Keys for Studio Mac' });
  await expect(keys.getByText(`${secret.slice(0, 15)}…`)).toBeVisible();
  await expect(keys.getByText('Never used · Never expires')).toBeVisible();
  await expect(page.getByText(secret)).toHaveCount(0);
});

test('a taken bench id keeps the dialog open with what was typed', async () => {
  await page.getByRole('button', { name: 'New service account' }).click();
  await page.getByLabel('Name', { exact: true }).fill('Studio Mac again');
  await page.getByLabel('Bench ID').fill('studio-mac');
  await page.getByLabel('What it’s for').fill('Same desk');
  await page.getByRole('button', { name: 'Create and show key' }).click();

  const dialog = page.getByRole('dialog', { name: 'New service account' });
  await expect(dialog.getByRole('alert')).toHaveText(/already exists/u);
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue(
    'Studio Mac again',
  );
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();
});

test('the dialog offers no harness update scope, which only pairing a bench grants', async () => {
  await page.getByRole('button', { name: 'New service account' }).click();
  const dialog = page.getByRole('dialog', { name: 'New service account' });

  await expect(dialog.getByText('heartbeat:write')).toBeVisible();
  await expect(dialog.getByText('telemetry:write')).toBeVisible();
  await expect(dialog.getByText('bench:harness-update')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();
});

test('the dialog offers artifact serving for the artifact origin’s account, unchecked until chosen', async () => {
  await page.getByRole('button', { name: 'New service account' }).click();
  const dialog = page.getByRole('dialog', { name: 'New service account' });

  await expect(dialog.getByText('artifact:serve')).toBeVisible();
  await expect(
    dialog.getByRole('checkbox', { name: /Artifact serving/u }),
  ).not.toBeChecked();
  await expect(
    dialog.getByRole('checkbox', { name: /Heartbeats/u }),
  ).toBeChecked();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();
});

test('the dialog offers artifact rendering for the renderer’s account, unchecked until chosen', async () => {
  await page.getByRole('button', { name: 'New service account' }).click();
  const dialog = page.getByRole('dialog', { name: 'New service account' });

  await expect(dialog.getByText('artifact:render')).toBeVisible();
  await expect(
    dialog.getByRole('checkbox', { name: /Artifact rendering/u }),
  ).not.toBeChecked();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();
});

test('an agent account’s key expires', async () => {
  await page.getByRole('button', { name: 'New service account' }).click();
  await page.getByRole('radio', { name: /Agent/u }).click();
  await page.getByLabel('Name', { exact: true }).fill('CI reviewer');
  await page.getByLabel('Agent name').fill('ci-reviewer');
  await page.getByLabel('What it’s for').fill('Runs in Actions');
  await page.getByRole('button', { name: 'Create and show key' }).click();
  await page.getByRole('button', { name: 'I’ve stored it' }).click();

  await expect(
    page
      .getByRole('list', { name: 'Keys for CI reviewer' })
      .getByText(/Never used · Expires /u),
  ).toBeVisible();
});

test('at 390 px Edit, New key, Remove and Revoke are 44 px tall', async () => {
  await page.setViewportSize(phone);
  await page.goto('/settings/service-accounts');

  await TapTargets.expectTallEnough(
    page.getByRole('button', { name: 'Edit Studio Mac' }),
  );
  await TapTargets.expectTallEnough(
    page.getByRole('button', { name: 'New key for Studio Mac' }),
  );
  await TapTargets.expectTallEnough(
    page.getByRole('button', { name: 'Remove Studio Mac' }),
  );
  await TapTargets.expectTallEnough(
    page
      .getByRole('list', { name: 'Keys for Studio Mac' })
      .getByRole('button', { name: /^Revoke / })
      .first(),
  );
  await page.setViewportSize({ width: 1280, height: 720 });
});

test('a service account needs no bench id or agent name, shows as a service, and its key never expires', async () => {
  await page.getByRole('button', { name: 'New service account' }).click();
  const dialog = page.getByRole('dialog', { name: 'New service account' });
  await dialog.getByRole('radio', { name: /Service/u }).click();

  await expect(dialog.getByLabel('Bench ID')).toHaveCount(0);
  await expect(dialog.getByLabel('Agent name')).toHaveCount(0);
  await expect(
    dialog.getByRole('checkbox', { name: /Artifact serving/u }),
  ).toBeChecked();
  await expect(
    dialog.getByRole('checkbox', { name: /Heartbeats/u }),
  ).not.toBeChecked();
  await dialog.getByLabel('Name', { exact: true }).fill('Artifact origin');
  await dialog.getByLabel('What it’s for').fill('Serves artifacts');
  await dialog.getByRole('button', { name: 'Create and show key' }).click();
  await page.getByRole('button', { name: 'I’ve stored it' }).click();

  const account = page.getByRole('listitem').filter({
    has: page.getByRole('heading', { name: 'Artifact origin', exact: true }),
  });
  await expect(account.getByText('Service', { exact: true })).toBeVisible();
  await expect(
    page
      .getByRole('list', { name: 'Keys for Artifact origin' })
      .getByText('Never used · Never expires'),
  ).toBeVisible();
});

test('editing an account changes its name, colour and scopes', async () => {
  await page.getByRole('button', { name: 'Edit Artifact origin' }).click();
  const dialog = page.getByRole('dialog', { name: 'Edit service account' });
  await expect(dialog.getByLabel('Name', { exact: true })).toHaveValue(
    'Artifact origin',
  );
  await expect(dialog.getByText('Make this a service account')).toHaveCount(0);

  await dialog.getByLabel('Name', { exact: true }).fill('Artifact renderer');
  await dialog.getByRole('radio', { name: 'rose' }).click();
  await dialog.getByRole('checkbox', { name: /Telemetry/u }).click();
  await dialog.getByRole('button', { name: 'Save changes' }).click();

  await expect(dialog).toBeHidden();
  await expect(
    page.getByRole('heading', { name: 'Artifact renderer', exact: true }),
  ).toBeVisible();
  await expect(
    page
      .getByRole('list', { name: 'Keys for Artifact renderer' })
      .getByText('Telemetry'),
  ).toBeVisible();
});

test('at 390 px the Edit dialog fills the screen, scrolls only down and has 44 px targets', async () => {
  await page.setViewportSize(phone);
  await page.goto('/settings/service-accounts');
  await page.getByRole('button', { name: 'Edit Studio Mac' }).click();
  const dialog = page.getByRole('dialog', { name: 'Edit service account' });

  const box = await dialog.boundingBox();
  expect(box).toMatchObject({
    x: 0,
    y: 0,
    width: phone.width,
    height: phone.height,
  });
  const overflow = await page.evaluate(() => ({
    page:
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
    dialog: Array.from(document.querySelectorAll('[role="dialog"]')).map(
      (element) => element.scrollWidth - element.clientWidth,
    ),
  }));
  expect(overflow.page).toBeLessThanOrEqual(0);
  expect(Math.max(...overflow.dialog)).toBeLessThanOrEqual(0);
  await TapTargets.expectTallEnough(dialog.getByLabel('Name', { exact: true }));
  await TapTargets.expectTallEnough(dialog.getByRole('radio').first());
  await TapTargets.expectTallEnough(
    dialog.getByRole('button', { name: 'Cancel' }),
  );
  await TapTargets.expectTallEnough(
    dialog.getByRole('button', { name: 'Save changes' }),
  );
  await TapTargets.expectTallEnough(
    dialog.locator('label').filter({ hasText: /Telemetry/u }),
  );
  await TapTargets.expectTallEnough(
    dialog.locator('label').filter({ hasText: 'Make this a service account' }),
  );

  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();
  await page.setViewportSize({ width: 1280, height: 720 });
});

test('a bench made a service leaves the benches and keeps its key', async () => {
  await page.goto('/settings/service-accounts');
  await page.getByRole('button', { name: 'Edit Studio Mac' }).click();
  const dialog = page.getByRole('dialog', { name: 'Edit service account' });
  await expect(dialog.getByText('Kind', { exact: true })).toBeVisible();
  await expect(dialog.getByText('Bench · studio-mac')).toBeVisible();
  const convert = dialog.getByRole('checkbox', { name: /Make this a serv/u });
  const scope = (name: RegExp) => dialog.getByRole('checkbox', { name });
  await convert.click();
  await expect(scope(/Artifact serving/u)).toBeChecked();
  await expect(scope(/Heartbeats/u)).not.toBeChecked();
  await expect(scope(/Telemetry/u)).not.toBeChecked();
  await convert.click();
  await expect(scope(/Heartbeats/u)).toBeChecked();
  await convert.click();
  await dialog.getByRole('button', { name: 'Save changes' }).click();

  await expect(dialog).toBeHidden();
  const account = page.getByRole('listitem').filter({
    has: page.getByRole('heading', { name: 'Studio Mac', exact: true }),
  });
  await expect(account.getByText('Service', { exact: true })).toBeVisible();
  await expect(account.getByText('studio-mac')).toHaveCount(0);
  await expect(
    page.getByRole('list', { name: 'Keys for Studio Mac' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Edit Studio Mac' }).click();
  await expect(
    page
      .getByRole('dialog', { name: 'Edit service account' })
      .getByText('Make this a service account'),
  ).toHaveCount(0);
  await page.keyboard.press('Escape');
});

test('revoking a key and removing an account', async () => {
  const keys = page.getByRole('list', { name: 'Keys for Studio Mac' });
  await keys.getByRole('button', { name: /^Revoke / }).click();
  await page.getByRole('button', { name: 'Revoke key' }).click();
  await expect(keys).toBeHidden();
  await expect(page.getByText('No keys. Issue one')).toBeVisible();

  await page.getByRole('button', { name: 'Remove CI reviewer' }).click();
  await page.getByRole('button', { name: 'Remove account' }).click();
  await expect(
    page.getByRole('heading', { name: 'CI reviewer', exact: true }),
  ).toBeHidden();
  await expect(
    page.getByRole('heading', { name: 'Studio Mac', exact: true }),
  ).toBeVisible();
});

test('a stale session confirms with a passkey, then issues the key with the account’s scopes', async () => {
  await page.goto('/settings/security');
  await page.getByLabel('Add a passkey').fill('Desk');
  await page.getByRole('button', { name: 'Add passkey' }).click();
  await expect(
    page.getByRole('list', { name: 'Your passkeys' }).getByText('Desk'),
  ).toBeVisible();
  await page.request.post(`${missionControl}/api/auth/__stub/age-session`);

  await page.goto('/settings/service-accounts');
  await page.getByRole('button', { name: 'New key for Studio Mac' }).click();
  await page.getByRole('button', { name: 'Confirm with a passkey' }).click();

  await expect(page.getByLabel('API key')).toHaveValue(/^dash_dev_/u);
  await page.getByRole('button', { name: 'I’ve stored it' }).click();
  const keys = page.getByRole('list', { name: 'Keys for Studio Mac' });
  await expect(keys.getByText('Artifact serving').first()).toBeVisible();
  await expect(keys.getByText('Heartbeats')).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: 'Confirm with a passkey' }),
  ).toBeHidden();
});
