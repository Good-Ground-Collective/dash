import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { ConnectionControlsVisitor } from '#support/connections/connection-controls-visitor.ts';
import { TypingElsewhere } from '#support/github/link/typing-elsewhere.ts';
import { desktop, phone, TapTargets } from '#support/layout/tap-targets.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });
const settings = '/settings/integrations/github';
const longLogin = 'W'.repeat(39);

let missionControl = '';
let visitor: ConnectionControlsVisitor;

/** The person's linked account on Settings › Integrations › GitHub. */
class LinkedAccount {
  static button(page: Page, login = 'ada') {
    return page.getByRole('button', {
      name: `Unlink GitHub account ${login}`,
      exact: true,
    });
  }

  static dialog(page: Page) {
    return page.getByRole('alertdialog');
  }

  static confirm(page: Page) {
    return LinkedAccount.dialog(page).getByRole('button', { name: 'Unlink' });
  }

  static alert(page: Page) {
    return page.locator('[data-part="github-link"]').getByRole('alert');
  }

  /** Holds the DELETE until the returned function is called. */
  static async hold(page: Page): Promise<() => void> {
    let release = (): void => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route('**/api/connections/github/link', async (route) => {
      await held;
      await route.continue();
    });
    return release;
  }

  static connect(page: Page) {
    return page.getByRole('link', { name: 'Connect GitHub' });
  }

  static async open(page: Page, role: 'owner' | 'member'): Promise<void> {
    await visitor.open(page, role, settings);
    await expect(
      page.getByRole('button', { name: /^Unlink GitHub account/u }),
    ).toBeVisible();
  }

  static async unlink(page: Page): Promise<void> {
    await LinkedAccount.button(page).click();
    await LinkedAccount.confirm(page).click();
  }

  static async unlinksSent(page: Page): Promise<number> {
    const response = await page.request.get(
      `${missionControl}/integrations/github/__stub/unlinks`,
    );
    return z.object({ count: z.number() }).parse(await response.json()).count;
  }

  static async refuse(page: Page, on: boolean): Promise<void> {
    await visitor.post(
      page,
      `/integrations/github/__stub/link-refuse?on=${String(on)}`,
    );
  }
}

test.beforeAll(async ({}, testInfo) => {
  missionControl = projectSettingsSchema.parse(
    testInfo.project.metadata,
  ).missionControlUrl;
  visitor = new ConnectionControlsVisitor({ missionControl });
});

test.beforeEach(async ({ page }) => {
  await visitor.signIn(page, { github: 'linked' });
});

for (const role of ['owner', 'member'] as const) {
  test(`a ${role} unlinks their account and is offered the link again`, async ({
    page,
  }) => {
    await LinkedAccount.open(page, role);
    await expect(page.locator('[data-part="github-link"]')).toContainText(
      'ada',
    );
    await expect(LinkedAccount.connect(page)).toHaveCount(0);

    await LinkedAccount.button(page).click();
    await expect(LinkedAccount.dialog(page)).toContainText('Unlink ada?');
    await LinkedAccount.confirm(page).click();

    await expect(page.locator('[data-part="github-link"]')).toHaveCount(0);
    await expect(LinkedAccount.connect(page)).toHaveAttribute(
      'href',
      '/setup/github',
    );
    await expect(LinkedAccount.connect(page)).toBeFocused();
    await expect(
      page.getByRole('link', { name: 'Add another account' }),
    ).toHaveCount(0);
    await expect(
      page.getByRole('list', { name: 'GitHub installs' }),
    ).toContainText('night-shift');
    expect(await LinkedAccount.unlinksSent(page)).toBe(1);
  });
}

test('a refused unlink says so on the row, and trying again works', async ({
  page,
}) => {
  await LinkedAccount.refuse(page, true);
  await LinkedAccount.open(page, 'owner');

  await LinkedAccount.unlink(page);

  await expect(LinkedAccount.alert(page)).toHaveText(
    'Dash couldn’t unlink GitHub. Try again.',
  );
  await expect(LinkedAccount.button(page)).toBeEnabled();
  await expect(LinkedAccount.button(page)).toBeFocused();

  await LinkedAccount.refuse(page, false);
  await LinkedAccount.unlink(page);
  await expect(LinkedAccount.connect(page)).toBeFocused();
  await expect(LinkedAccount.alert(page)).toHaveCount(0);
});

test('an ended session says to sign in again, with focus back on the button', async ({
  page,
}) => {
  await page.route('**/api/connections/github/link', (route) =>
    route.fulfill({
      status: 401,
      headers: {
        'access-control-allow-origin': new URL(page.url()).origin,
        'access-control-allow-credentials': 'true',
      },
      json: { code: 'SIGN_IN_REQUIRED' },
    }),
  );
  await LinkedAccount.open(page, 'owner');

  await LinkedAccount.unlink(page);

  await expect(LinkedAccount.alert(page)).toHaveText(
    'Your session ended. Sign in again to unlink GitHub.',
  );
  await expect(LinkedAccount.button(page)).toBeFocused();
});

test('unlinking clears the banner that said GitHub is connected', async ({
  page,
}) => {
  await visitor.open(
    page,
    'owner',
    `${settings}?connect=linked&provider=github`,
  );
  const banner = page.getByText('GitHub is connected.');
  await expect(banner).toBeVisible();

  await LinkedAccount.unlink(page);

  await expect(LinkedAccount.connect(page)).toBeVisible();
  await expect(banner).toHaveCount(0);
});

test('an owner whose accounts fail to load is told, and can still add one', async ({
  page,
}) => {
  await page.route('**/integrations/github/accounts?*', (route) =>
    route.fulfill({
      status: 500,
      headers: {
        'access-control-allow-origin': new URL(page.url()).origin,
        'access-control-allow-credentials': 'true',
      },
      json: { code: 'UNAVAILABLE' },
    }),
  );

  await visitor.open(page, 'owner', settings);

  await expect(page.getByRole('alert')).toContainText(
    'Dash couldn’t load your GitHub accounts.',
  );
  await expect(
    page.getByRole('link', { name: 'Add another account' }),
  ).toBeVisible();
  await expect(LinkedAccount.connect(page)).toHaveCount(0);
});

test('the button is disabled while the unlink runs', async ({ page }) => {
  const release = await LinkedAccount.hold(page);
  await LinkedAccount.open(page, 'owner');

  await LinkedAccount.unlink(page);

  await expect(LinkedAccount.button(page)).toBeDisabled();
  release();
  await expect(LinkedAccount.connect(page)).toBeVisible();
});

test('a refusal leaves focus where the person moved it', async ({ page }) => {
  await LinkedAccount.refuse(page, true);
  const release = await LinkedAccount.hold(page);
  await LinkedAccount.open(page, 'owner');
  await LinkedAccount.unlink(page);
  await TypingElsewhere.start(page);

  release();
  await expect(LinkedAccount.alert(page)).toBeVisible();
  await expect(LinkedAccount.button(page)).toBeEnabled();

  await TypingElsewhere.expectUninterrupted(page);
});

test('a success leaves focus where the person moved it', async ({ page }) => {
  const release = await LinkedAccount.hold(page);
  await LinkedAccount.open(page, 'owner');
  await LinkedAccount.unlink(page);
  await TypingElsewhere.start(page);

  release();
  await expect(LinkedAccount.connect(page)).toBeVisible();
  await expect(page.locator('[data-part="github-link"]')).toHaveCount(0);

  await TypingElsewhere.expectUninterrupted(page);
});

test('keeping the account in the dialog sends nothing', async ({ page }) => {
  await LinkedAccount.open(page, 'owner');

  await LinkedAccount.button(page).click();
  await LinkedAccount.dialog(page)
    .getByRole('button', { name: 'Keep' })
    .click();

  await expect(LinkedAccount.dialog(page)).toHaveCount(0);
  await expect(LinkedAccount.button(page)).toBeVisible();
  expect(await LinkedAccount.unlinksSent(page)).toBe(0);
});

test('a second click that lands on the dialog’s confirm does not unlink', async ({
  page,
}) => {
  await LinkedAccount.open(page, 'owner');
  await LinkedAccount.button(page).click();

  await LinkedAccount.confirm(page).hover();
  await page.mouse.down({ clickCount: 2 });
  await page.mouse.up({ clickCount: 2 });

  await expect(LinkedAccount.dialog(page)).toBeVisible();
  expect(await LinkedAccount.unlinksSent(page)).toBe(0);
});

test('a double click on the dialog’s confirm sends one DELETE', async ({
  page,
}) => {
  await LinkedAccount.open(page, 'owner');
  await LinkedAccount.button(page).click();

  await LinkedAccount.confirm(page).dblclick();

  await expect(LinkedAccount.connect(page)).toBeVisible();
  expect(await LinkedAccount.unlinksSent(page)).toBe(1);
});

test('Enter on the dialog’s focused confirm sends one DELETE', async ({
  page,
}) => {
  await LinkedAccount.open(page, 'owner');
  await LinkedAccount.button(page).click();

  await expect(LinkedAccount.dialog(page)).toBeFocused();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(LinkedAccount.confirm(page)).toBeFocused();
  await page.keyboard.press('Enter');

  await expect(LinkedAccount.connect(page)).toBeVisible();
  expect(await LinkedAccount.unlinksSent(page)).toBe(1);
});

test('linking again brings the row back', async ({ page }) => {
  await LinkedAccount.open(page, 'owner');
  await LinkedAccount.unlink(page);

  await LinkedAccount.connect(page).click();
  await expect(page).toHaveURL(/\/setup\/github$/u);
  await page.waitForLoadState('networkidle');
  await LinkedAccount.connect(page).click();
  await expect(page).toHaveURL(/\/setup\/github/u);
  await expect(page.getByText('night-shift').first()).toBeVisible();

  await LinkedAccount.open(page, 'owner');
  await expect(LinkedAccount.button(page)).toBeVisible();
});

for (const [width, viewport] of Object.entries({ desktop, phone })) {
  test(`the Unlink button is a 44 px target at ${width} width`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await LinkedAccount.open(page, 'member');

    await TapTargets.expectTallEnough(LinkedAccount.button(page));
  });
}

for (const mode of ['light', 'dark'] as const) {
  test(`a 39-character login wraps at 390 px in ${mode} mode`, async ({
    page,
    baseURL,
  }) => {
    await page
      .context()
      .addCookies([{ name: 'dash-mode', value: mode, url: baseURL ?? '' }]);
    await page.setViewportSize(phone);
    await visitor.post(
      page,
      `/integrations/github/__stub/link-login?login=${longLogin}`,
    );
    await LinkedAccount.open(page, 'owner');
    await expect(page.locator('html')).toHaveAttribute('data-mode', mode);

    const button = LinkedAccount.button(page, longLogin);
    await expect(button).toBeInViewport({ ratio: 1 });
    await TapTargets.expectTallEnough(button);
    const sideways = () =>
      page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      );
    expect(await sideways()).toBeLessThanOrEqual(0);

    await button.click();
    const title = LinkedAccount.dialog(page).getByRole('heading');
    await expect(title).toHaveText(`Unlink ${longLogin}?`);
    expect(
      await title.evaluate(
        (element) => element.scrollWidth - element.clientWidth,
      ),
    ).toBeLessThanOrEqual(0);
    expect(await sideways()).toBeLessThanOrEqual(0);
  });
}
