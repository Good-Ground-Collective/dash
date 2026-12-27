import { expect, type Locator, type Page, test } from '@playwright/test';
import { z } from 'zod';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });
const searchesSchema = z.object({ searches: z.array(z.string()) });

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

/** The Jira follow picker of the first site on the Objectives page, as a person choosing what Dash reads sees it. */
class Picker {
  static async open(): Promise<void> {
    await Picker.openPanel();
    await expect(Picker.panel()).toBeVisible();
    await expect(
      Picker.panel().getByText('Checking for Jira sites'),
    ).toHaveCount(0);
    if (
      (await Picker.panel().getByText('Choose what to follow').count()) === 0
    ) {
      await Picker.addSite();
      await Picker.openPanel();
    }
    await expect(Picker.summary()).toBeVisible();
    await Picker.summary().click();
    await expect(Picker.search()).toBeVisible();
  }

  /** Waits for the page to hydrate before the click, which is lost if it lands first. */
  static async openPanel(): Promise<void> {
    await page.goto('/objectives');
    await page.waitForLoadState('networkidle');
    await page.getByRole('button', { name: 'Track new' }).click();
  }

  static async addSite(): Promise<void> {
    await page.goto('/settings/integrations/jira');
    const settings = page.getByRole('region', { name: 'Sites', exact: true });
    await expect(
      settings.getByRole('button', { name: 'Add site' }),
    ).toBeEnabled();
    await settings
      .getByLabel('Site', { exact: true })
      .fill('example-synthetic');
    await settings.getByLabel('Atlassian email').fill('dev@example.com');
    await settings.getByLabel('API token').fill('synthetic-token-abcd');
    await settings.getByRole('button', { name: 'Add site' }).click();
    await expect(settings).toContainText('Added example-synthetic');
  }

  static panel(): Locator {
    return page.getByRole('dialog', { name: 'What to follow' });
  }

  static summary(): Locator {
    return Picker.panel().getByText('Choose what to follow');
  }

  static search(): Locator {
    return Picker.panel().getByLabel('Search ideas and epics');
  }

  static followed(): Locator {
    return Picker.panel()
      .getByRole('list', { name: /^Followed on/u })
      .getByRole('listitem');
  }

  static results(): Locator {
    return Picker.panel()
      .getByRole('list', { name: /^Search results on/u })
      .getByRole('listitem');
  }

  static async searchesSent(): Promise<string[]> {
    const response = await page.request.get(
      `${missionControl}/__stub/jira-follow-searches`,
    );
    return searchesSchema.parse(await response.json()).searches;
  }

  static async overflow(): Promise<number> {
    return page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );
  }

  /** Every control in the picker is at least 44 px tall, the tap target. */
  static async assertTapTargets(): Promise<void> {
    const controls = Picker.panel().locator(
      'details a, details button, details input:not([type="hidden"]), details summary',
    );
    for (const control of await controls.all()) {
      const box = await control.boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
    }
  }
}

test('a connected site offers the picker on the Objectives page, with nothing followed to start', async () => {
  await Picker.open();

  await expect(Picker.panel()).toContainText('You follow nothing on this site');
  await expect(Picker.summary()).toContainText('0 followed');
});

test('with no Jira site the section says so and links to Settings', async () => {
  const route = '**/api/jira/sites';
  await page.route(route, async (request) => {
    if (request.request().method() === 'GET') {
      await request.fulfill({ status: 200, json: { sites: [] } });
    } else {
      await request.fallback();
    }
  });
  try {
    await Picker.openPanel();

    await expect(Picker.panel()).toContainText('No Jira site is connected');
    await Picker.panel()
      .getByRole('link', { name: 'Connect one in Settings' })
      .click();
    await expect(page).toHaveURL(/\/settings\/integrations\/jira$/u);
  } finally {
    await page.unroute(route);
  }
});

test('typing searches once after a pause and lists ideas and epics by key and summary', async () => {
  await Picker.open();

  await Picker.search().pressSequentially('onboarding');

  await expect(Picker.results()).toHaveCount(2);
  await expect(Picker.results().first()).toContainText('NOVA-1');
  await expect(Picker.results().first()).toContainText('idea');
  await expect(Picker.results().last()).toContainText('ACME-3');
  await expect(Picker.results().last()).toContainText('epic');
  expect(await Picker.searchesSent()).toEqual(['onboarding']);

  await Picker.search().fill('acme-7');
  await expect(Picker.results()).toHaveCount(1);
  await expect(Picker.results().first()).toContainText('Guided setup wizard');
});

test('one character searches nothing, and no match is said so', async () => {
  await Picker.open();
  const before = (await Picker.searchesSent()).length;

  await Picker.search().fill('n');
  await page.waitForTimeout(600);
  expect((await Picker.searchesSent()).length).toBe(before);
  await expect(Picker.results()).toHaveCount(0);

  await Picker.search().fill('zzzzzz');
  await expect(Picker.panel()).toContainText('matches “zzzzzz”');
});

test('following an idea and an epic lists them, survives a reload, and unfollowing removes one', async () => {
  await Picker.open();
  await Picker.search().fill('onboarding');
  await expect(Picker.results()).toHaveCount(2);

  await Picker.results()
    .first()
    .getByRole('button', { name: /^Follow/u })
    .click();
  await expect(Picker.followed()).toHaveCount(1);
  await expect(Picker.panel()).toContainText('Saved. Dash reads this site');
  await Picker.results()
    .last()
    .getByRole('button', { name: /^Follow/u })
    .click();
  await expect(Picker.followed()).toHaveCount(2);
  await expect(Picker.results().first()).toContainText('Unfollow');

  await page.reload();
  await page.waitForLoadState('networkidle');
  await page.getByRole('button', { name: 'Track new' }).click();
  await expect(Picker.summary()).toContainText('2 followed');
  await Picker.summary().click();
  await expect(Picker.followed()).toHaveCount(2);
  await expect(Picker.followed().first()).toContainText('NOVA-1');

  await Picker.followed()
    .first()
    .getByRole('button', { name: /^Unfollow/u })
    .click();
  await expect(Picker.followed()).toHaveCount(1);
  await expect(Picker.followed().first()).toContainText('ACME-3');
});

test('never lists more than 50 results', async () => {
  await Picker.open();

  await Picker.search().fill('many');

  await expect(Picker.results()).toHaveCount(50);
});

test('a refused search is announced and lists nothing', async () => {
  await Picker.open();

  await Picker.search().fill('refused');

  await expect(Picker.panel().getByRole('alert')).toContainText(
    'Atlassian rejected the token',
  );
  await expect(Picker.results()).toHaveCount(0);
});

test('a follows list that fails to load is reported, not left checking', async () => {
  const route = '**/api/jira/sites/*/follows';
  await page.route(route, async (request) => {
    if (request.request().method() === 'GET') {
      await request.fulfill({ status: 500, json: { code: 'UNAVAILABLE' } });
    } else {
      await request.fallback();
    }
  });
  try {
    await Picker.open();

    await expect(Picker.panel().getByRole('alert')).toContainText(
      'couldn’t list what you follow',
    );
    await expect(
      Picker.panel().getByText('Checking what you follow'),
    ).toHaveCount(0);
  } finally {
    await page.unroute(route);
  }
});

for (const mode of ['light', 'dark'] as const) {
  test(`at 390 px in ${mode} mode the picker does not scroll sideways and every control is a 44 px target`, async ({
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

    await Picker.open();
    await expect(page.locator('html')).toHaveAttribute('data-mode', mode);
    await Picker.search().fill('planning');
    await expect(Picker.results().first()).toBeVisible();

    expect(await Picker.overflow()).toBeLessThanOrEqual(0);
    await Picker.assertTapTargets();

    page = original;
    await context.close();
  });
}
