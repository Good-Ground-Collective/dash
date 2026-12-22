import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { phone, TapTargets } from './support/layout/tap-targets.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

test.describe.configure({ mode: 'serial' });

let page: Page;
let missionControl = '';

interface Seed {
  devices?: { name: string; platform: string; lastUsedAt: string | null }[];
  listFails?: boolean;
  remove?: string;
}

class Seeding {
  static async seed(body: Seed): Promise<void> {
    const response = await page.request.post(
      `${missionControl}/api/auth/__stub/device-tokens`,
      { data: body },
    );
    expect(response.ok()).toBe(true);
  }

  static async remove(name: string): Promise<void> {
    await Seeding.seed({ remove: name });
  }

  static async standard(): Promise<void> {
    await Seeding.seed({
      devices: [
        {
          name: 'Ada’s iPhone',
          platform: 'ios',
          lastUsedAt: new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString(),
        },
        { name: 'Spare phone', platform: 'ios', lastUsedAt: null },
      ],
    });
  }
}

test.beforeAll(async ({ browser, baseURL }, testInfo) => {
  const { missionControlUrl } = projectSettingsSchema.parse(
    testInfo.project.metadata,
  );
  missionControl = missionControlUrl;
  const context = await browser.newContext({ baseURL: baseURL ?? '' });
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
  await Seeding.standard();
});

test('an empty panel says so before any phone signs in', async () => {
  await Seeding.seed({ devices: [] });
  await page.goto('/settings/security');

  await expect(page.getByRole('heading', { name: 'Devices' })).toBeVisible();
  await expect(page.getByText('No devices are signed in.')).toBeVisible();

  await Seeding.standard();
});

test('the Devices panel lists each phone below Passkeys', async () => {
  await page.goto('/settings/security');

  const devices = page.getByRole('list', { name: 'Your devices' });
  const rows = devices.getByRole('listitem');
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText('Ada’s iPhone');
  await expect(rows.nth(0).locator('.detail').first()).toHaveText('iPhone');
  await expect(rows.nth(0)).toContainText(/Added Nov 1, 2026/u);
  await expect(rows.nth(0)).toContainText('Used yesterday');
  await expect(rows.nth(1)).toContainText('Spare phone');
  await expect(rows.nth(1)).toContainText('Never used');

  const passkeys = await page
    .getByRole('heading', { name: 'Passkeys' })
    .boundingBox();
  const heading = await page
    .getByRole('heading', { name: 'Devices' })
    .boundingBox();
  expect(heading?.y ?? 0).toBeGreaterThan(passkeys?.y ?? Infinity);
});

test('at 390 px rows wrap without sideways scroll and Revoke is 44 px tall', async () => {
  await page.setViewportSize(phone);
  await page.goto('/settings/security');

  await expect(
    page.getByRole('button', { name: 'Revoke Ada’s iPhone' }),
  ).toBeVisible();
  const overflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  await TapTargets.expectTallEnough(
    page.getByRole('button', { name: 'Revoke Ada’s iPhone' }),
  );
  await TapTargets.expectTallEnough(
    page.getByRole('button', { name: 'Revoke Spare phone' }),
  );
});

test('keeping a device in the confirm dialog leaves it listed', async () => {
  await page.goto('/settings/security');
  await page.getByRole('button', { name: 'Revoke Spare phone' }).click();

  const dialog = page.getByRole('alertdialog', {
    name: 'Revoke “Spare phone”?',
  });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Keep' }).click();

  await expect(dialog).toBeHidden();
  await expect(
    page.getByRole('list', { name: 'Your devices' }).getByText('Spare phone'),
  ).toBeVisible();
});

test('revoking a device removes its row', async () => {
  await page.goto('/settings/security');
  await page.getByRole('button', { name: 'Revoke Spare phone' }).click();
  await page
    .getByRole('alertdialog', { name: 'Revoke “Spare phone”?' })
    .getByRole('button', { name: 'Revoke device' })
    .click();

  const devices = page.getByRole('list', { name: 'Your devices' });
  await expect(devices.getByText('Spare phone')).toHaveCount(0);
  await expect(devices.getByText('Ada’s iPhone')).toBeVisible();
});

test('a stale session confirms with a passkey, then revokes the device', async () => {
  await page.goto('/settings/security');
  await page.getByLabel('Add a passkey').fill('Desk');
  await page.getByRole('button', { name: 'Add passkey' }).click();
  await expect(
    page.getByRole('list', { name: 'Your passkeys' }).getByText('Desk'),
  ).toBeVisible();
  await page.request.post(`${missionControl}/api/auth/__stub/age-session`);

  await page.getByRole('button', { name: 'Revoke Ada’s iPhone' }).click();
  await page
    .getByRole('alertdialog', { name: 'Revoke “Ada’s iPhone”?' })
    .getByRole('button', { name: 'Revoke device' })
    .click();
  await expect(
    page.getByRole('list', { name: 'Your devices' }).getByText('Ada’s iPhone'),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Confirm with a passkey' }).click();

  await expect(page.getByText('No devices are signed in.')).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Confirm with a passkey' }),
  ).toBeHidden();
});

test('a device revoked elsewhere reads as already signed out', async () => {
  await Seeding.seed({
    devices: [{ name: 'Old tablet', platform: 'ios', lastUsedAt: null }],
  });
  await page.goto('/settings/security');
  await page.request.post(`${missionControl}/api/auth/__stub/age-session`);

  await page.getByRole('button', { name: 'Revoke Old tablet' }).click();
  await page
    .getByRole('alertdialog', { name: 'Revoke “Old tablet”?' })
    .getByRole('button', { name: 'Revoke device' })
    .click();
  const confirm = page.getByRole('button', { name: 'Confirm with a passkey' });
  await expect(confirm).toBeVisible();
  await Seeding.remove('Old tablet');
  await confirm.click();

  await expect(
    page.getByText('That device is already signed out.'),
  ).toBeVisible();
  await expect(confirm).toBeHidden();
  await expect(
    page.getByRole('list', { name: 'Your devices' }).getByText('Old tablet'),
  ).toHaveCount(0);
});

test('when Mission Control can’t list devices the page still renders', async () => {
  await Seeding.seed({ listFails: true });
  await page.goto('/settings/security');

  await expect(
    page.getByText(
      'Mission Control didn’t list your devices. Reload to try again.',
    ),
  ).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Passkeys' })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Your devices' })).toHaveCount(0);
});
