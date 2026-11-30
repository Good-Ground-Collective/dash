import { expect, type Locator, type Page, test } from '@playwright/test';
import { z } from 'zod';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });
const sentTokensSchema = z.object({ tokens: z.array(z.string()) });

const tokenPageUrl =
  'https://github.com/settings/tokens/new?scopes=read:project&description=Dash%20Projects';
const goodToken = 'ghp_fakeProjectsToken0123456789';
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

/** The Settings › GitHub page as a person with an organisation and a personal account sees it. */
class Settings {
  static async open(): Promise<void> {
    await page.goto('/settings/github');
    await expect(Settings.personal()).toBeVisible();
  }

  static personal(on: Page = page): Locator {
    return on
      .getByRole('list', { name: 'GitHub installs' })
      .getByRole('listitem')
      .filter({ hasText: 'ada' });
  }

  static section(on: Page = page): Locator {
    return Settings.personal(on).getByRole('region', {
      name: 'Read my personal Projects',
    });
  }

  static field(): Locator {
    return Settings.section().getByLabel(/classic token/iu);
  }

  static async replace(token: string): Promise<void> {
    await Settings.section()
      .getByRole('button', { name: 'Replace token' })
      .click();
    await Settings.paste(token, 'Save token');
  }

  static async paste(token: string, button: string | RegExp): Promise<void> {
    await Settings.field().fill(token);
    await Settings.section().getByRole('button', { name: button }).click();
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
      `${missionControl}/__stub/projects-tokens`,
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

test('only a personal account offers the Projects token, with what it is for and GitHub’s pre-filled page', async () => {
  await Settings.open();

  await expect(
    page.getByRole('region', { name: 'Read my personal Projects' }),
  ).toHaveCount(1);
  await expect(Settings.personal()).toContainText(
    'its initiatives need a Projects token of yours',
  );
  await expect(Settings.section()).toContainText('read:project');
  await expect(
    Settings.section().getByRole('link', { name: /Create a token on GitHub/u }),
  ).toHaveAttribute('href', tokenPageUrl);
  await expect(Settings.section()).toContainText('No token yet');
  await expect(
    page
      .getByRole('list', { name: 'GitHub installs' })
      .getByRole('listitem')
      .filter({ hasText: 'acme-labs' }),
  ).not.toContainText('Projects token');
});

test('saving a token shows only its last four characters, never the token', async () => {
  await Settings.open();

  await Settings.paste(goodToken, 'Save token');

  await expect(Settings.section()).toContainText('Classic token set');
  await expect(Settings.section()).toContainText('Ending 6789');
  await expect(Settings.section()).toContainText('read:project');
  await expect(
    Settings.section().getByRole('status').filter({ hasText: 'Token saved' }),
  ).toBeVisible();
  await expect(Settings.field()).toHaveCount(0);
  await expect(
    Settings.section().getByRole('status').getByRole('button'),
  ).toHaveCount(0);
  expect(await page.content()).not.toContain(goodToken);

  await page.reload();
  await expect(Settings.section()).toContainText('Ending 6789');
  expect(await page.content()).not.toContain(goodToken);
});

test('a token with broader scopes is kept with a warning that suggests read:project alone', async () => {
  await Settings.open();

  await Settings.replace('ghp_broadScopesToken0000001111');

  await expect(Settings.section()).toContainText('Ending 1111');
  await expect(Settings.section()).toContainText('repo, read:project');
  await expect(
    Settings.section().getByRole('button', { name: 'Replace token' }),
  ).toBeFocused();
  await expect(Settings.section()).toContainText(
    'a token with just read:project is safer',
  );
});

test('a refused token is announced as an alert and replaces nothing', async () => {
  await Settings.open();

  await Settings.replace('ghp_fineGrainedToken0123456789');

  await expect(
    Settings.section()
      .getByRole('alert')
      .filter({ hasText: 'That is a fine-grained token' }),
  ).toBeVisible();
  await expect(Settings.section()).toContainText('Ending 1111');

  await Settings.paste('ghp_otherAccountToken0123456789', 'Save token');

  await expect(Settings.section().getByRole('alert')).toContainText(
    'belongs to grace, not ada',
  );
  await expect(Settings.section()).toContainText('Ending 1111');
  expect(await Settings.sentTokens()).toContain(
    'ghp_fineGrainedToken0123456789',
  );
});

test('Replace opens the input and Cancel returns to the set state untouched', async () => {
  await Settings.open();
  await expect(Settings.field()).toHaveCount(0);

  const replaceButton = Settings.section().getByRole('button', {
    name: 'Replace token',
  });
  await expect(replaceButton).toBeVisible();
  await expect(
    Settings.section().getByRole('status').getByRole('button'),
  ).toHaveCount(0);
  await replaceButton.click();

  await expect(Settings.field()).toBeVisible();
  await expect(Settings.field()).toBeFocused();
  await Settings.field().fill('ghp_neverSaved');
  await Settings.section().getByRole('button', { name: 'Cancel' }).click();
  await expect(replaceButton).toBeFocused();

  await expect(Settings.field()).toHaveCount(0);
  await expect(Settings.section()).toContainText('Classic token set');
  await expect(Settings.section()).toContainText('Ending 1111');
  expect(await Settings.sentTokens()).not.toContain('ghp_neverSaved');
});

test('removing the token puts the section back to no token', async () => {
  await Settings.open();

  await Settings.section()
    .getByRole('button', { name: 'Remove token' })
    .click();

  await expect(Settings.section()).toContainText('No token yet');
  await expect(Settings.field()).toBeVisible();
  await expect(Settings.field()).toBeFocused();
  await expect(
    Settings.section().getByRole('button', { name: 'Remove token' }),
  ).toHaveCount(0);
  await expect(
    Settings.section().getByRole('button', { name: 'Save token' }),
  ).toBeVisible();
});

test('without JavaScript a submit never sends the token anywhere', async ({
  browser,
  baseURL,
}) => {
  const fakeToken = 'ghp_noScriptToken0123456789';
  const context = await browser.newContext({
    baseURL: baseURL ?? '',
    javaScriptEnabled: false,
    storageState: await page.context().storageState(),
  });
  const bare = await context.newPage();
  await bare.goto('/settings/github');
  const section = Settings.section(bare);
  const before = bare.url();

  await expect(section).toBeVisible();
  await expect(section.getByLabel(/classic token/iu)).toHaveCount(0);
  await expect(
    section.getByRole('button', { name: /^(?:Save|Replace) token$/u }),
  ).toHaveCount(0);
  await bare.waitForTimeout(500);

  expect(bare.url()).toBe(before);
  expect(await Settings.sentTokens()).not.toContain(fakeToken);
  await context.close();
});

test('when the status cannot be loaded the form still appears with an alert', async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({
    baseURL: baseURL ?? '',
    storageState: await page.context().storageState(),
  });
  await context.route('**/api/connections/*/projects-token', async (route) => {
    if (route.request().method() === 'GET') {
      await route.fulfill({ status: 500, body: '{}' });
    } else {
      await route.continue();
    }
  });
  const failing = await context.newPage();
  await failing.goto('/settings/github');
  const section = Settings.section(failing);

  await expect(section.getByLabel(/classic token/iu)).toBeVisible();
  await expect(
    section.getByRole('button', { name: 'Save token' }),
  ).toBeVisible();
  await expect(section.getByRole('alert')).toBeVisible();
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
    await Settings.paste('ghp_broadScopesToken0000001111', 'Save token');
    await expect(
      Settings.section().getByRole('status').filter({ hasText: 'Token saved' }),
    ).toBeVisible();
    await Settings.assertTapTargets();
    await Settings.replace('ghp_fineGrainedToken0123456789');
    await expect(Settings.section().getByRole('alert')).toContainText(
      'fine-grained',
    );

    expect(await Settings.overflow()).toBeLessThanOrEqual(0);
    await Settings.assertTapTargets();
    await Settings.section().getByRole('button', { name: 'Cancel' }).click();
    await Settings.assertTapTargets();
    await Settings.section()
      .getByRole('button', { name: 'Remove token' })
      .click();
    await expect(Settings.field()).toBeVisible();

    page = original;
    await context.close();
  });
}
