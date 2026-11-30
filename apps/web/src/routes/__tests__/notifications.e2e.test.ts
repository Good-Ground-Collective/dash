import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });
const registeredSchema = z.object({ endpoints: z.array(z.string()) });

const fakeEndpoint = 'https://fcm.googleapis.com/fcm/send/e2e-browser';

test.describe.configure({ mode: 'serial' });
test.use({ permissions: ['notifications'] });

let missionControl = '';

class Notifications {
  static async signIn(page: Page): Promise<void> {
    await page.request.post(`${missionControl}/api/auth/__stub/reset`);
    await page.request.post(`${missionControl}/api/auth/__stub/sign-in`);
  }

  /** Chromium in Playwright can't reach a push service, so this browser's `PushManager` keeps its subscription in local storage instead. */
  static async fakePushService(page: Page): Promise<void> {
    await page.addInitScript((endpoint) => {
      const subscription = (): PushSubscription =>
        Object.create(PushSubscription.prototype, {
          endpoint: { value: endpoint },
          toJSON: {
            value: () => ({
              endpoint,
              keys: { p256dh: 'e2e-p256dh', auth: 'e2e-auth' },
            }),
          },
          unsubscribe: {
            value: async () => {
              localStorage.removeItem('e2e-push');
              return true;
            },
          },
        });
      PushManager.prototype.getSubscription = async () =>
        localStorage.getItem('e2e-push') === null ? null : subscription();
      PushManager.prototype.subscribe = async () => {
        localStorage.setItem('e2e-push', 'on');
        return subscription();
      };
    }, fakeEndpoint);
  }

  static panel(page: Page) {
    return page.getByRole('region', { name: 'Notifications' });
  }

  static async registered(page: Page): Promise<string[]> {
    const response = await page.request.get(
      `${missionControl}/api/push/__stub/subscriptions`,
    );
    return registeredSchema.parse(await response.json()).endpoints;
  }
}

test.beforeAll(async ({}, testInfo) => {
  missionControl = projectSettingsSchema.parse(
    testInfo.project.metadata,
  ).missionControlUrl;
});

test('turns notifications on for this browser and back off', async ({
  page,
}) => {
  await Notifications.signIn(page);
  await Notifications.fakePushService(page);
  await page.goto('/settings/notifications');
  const panel = Notifications.panel(page);
  await expect(panel).toContainText('Notifications are off in this browser.');

  await panel.getByRole('button', { name: 'Turn on notifications' }).click();

  await expect(panel).toContainText('Notifications are on in this browser.');
  expect(await Notifications.registered(page)).toEqual([fakeEndpoint]);
  await page.reload();
  await expect(panel).toContainText('Notifications are on in this browser.');

  await panel.getByRole('button', { name: 'Turn off notifications' }).click();

  await expect(panel).toContainText('Notifications are off in this browser.');
  expect(await Notifications.registered(page)).toEqual([]);
});

test('is reachable from the settings sidebar', async ({ page }) => {
  await Notifications.signIn(page);
  await page.goto('/settings/profile');

  await page.getByRole('link', { name: 'Notifications' }).click();

  await expect(
    page.getByRole('heading', { name: 'Notifications', level: 1 }),
  ).toBeVisible();
});

test('links the manifest and registers a service worker', async ({ page }) => {
  await page.goto('/sign-in');

  const href = await page.locator('link[rel="manifest"]').getAttribute('href');
  const manifest = await page.request.get(new URL(href ?? '', page.url()).href);

  expect(manifest.ok()).toBe(true);
  await page.waitForFunction(
    async () => (await navigator.serviceWorker.ready).active !== null,
  );
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('fits the screen with a tappable button', async ({ page }) => {
    await Notifications.signIn(page);
    await Notifications.fakePushService(page);
    await page.goto('/settings/notifications');
    const button = Notifications.panel(page).getByRole('button', {
      name: 'Turn on notifications',
    });

    await expect(button).toBeVisible();

    const box = await button.boundingBox();
    expect(box?.height).toBeGreaterThanOrEqual(44);
    const overflow = await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });
});
