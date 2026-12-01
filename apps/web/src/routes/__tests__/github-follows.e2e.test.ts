import { expect, type Locator, type Page, test } from '@playwright/test';
import { z } from 'zod';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

const mobile = { width: 390, height: 844 };
const minimumTapTarget = 44;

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
    `${missionControl}/objectives/__stub/scenario?name=populated`,
  );
  await page.request.post(
    `${missionControl}/integrations/github/__stub/feed?name=populated`,
  );
});

/** The GitHub follow picker of one connection of the GitHub feed, in the sheet Track new opens. Organisation `acme-labs` unless told otherwise. */
class Picker {
  static async open(account = 'acme-labs'): Promise<void> {
    await page.goto('/objectives');
    await page.getByRole('button', { name: 'Track new' }).click();
    await expect(Picker.sheet()).toBeVisible();
    await expect(Picker.summary(account)).toBeVisible();
    await Picker.summary(account).click();
  }

  static async openWithProjects(): Promise<void> {
    await Picker.open();
    await expect(Picker.available()).not.toHaveCount(0);
  }

  static sheet(): Locator {
    return page.getByRole('dialog', { name: 'What to follow' });
  }

  static connection(account = 'acme-labs'): Locator {
    return Picker.sheet()
      .getByRole('list', { name: 'GitHub connections to follow from' })
      .getByRole('listitem')
      .filter({ has: page.getByText(account, { exact: true }) })
      .first();
  }

  static summary(account = 'acme-labs'): Locator {
    return Picker.connection(account).locator('summary').filter({
      hasText: 'Choose what to follow',
    });
  }

  static followed(): Locator {
    return Picker.connection()
      .getByRole('list', { name: /^Followed on/u })
      .getByRole('listitem');
  }

  static available(): Locator {
    return Picker.connection()
      .getByRole('list', { name: /^Projects on/u })
      .getByRole('listitem');
  }

  static async overflow(): Promise<number> {
    return page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );
  }

  /** Visible controls in the sheet shorter than a finger's tap target. */
  static async smallControls(): Promise<string[]> {
    return page.evaluate((minimum) => {
      const sheet = document.querySelector('[role="dialog"]');
      const controls = sheet?.querySelectorAll<HTMLElement>(
        'a, button, input:not([type="hidden"]), summary',
      );
      return [...(controls ?? [])].flatMap((control) => {
        const box = control.getBoundingClientRect();
        if (box.width === 0 || box.height === 0) return [];
        return box.height + 0.5 >= minimum
          ? []
          : [`${control.tagName.toLowerCase()} ${String(box.height)}px`];
      });
    }, minimumTapTarget);
  }
}

test('Track new opens What to follow in a sheet with GitHub and Jira groups, and no section sits below the list', async () => {
  await page.goto('/objectives');
  await expect(
    page.getByRole('region', { name: 'What to follow' }),
  ).toHaveCount(0);

  await page.getByRole('button', { name: 'Track new' }).click();

  await expect(Picker.sheet()).toBeVisible();
  await expect(
    Picker.sheet().getByRole('heading', { level: 2, name: 'What to follow' }),
  ).toBeVisible();
  const groups = Picker.sheet().getByRole('heading', { level: 3 });
  await expect(groups).toHaveText(['GitHub', 'Jira']);
});

test('with nothing followed the picker says Dash shows the 10 most recent Projects and that following narrows it', async () => {
  await Picker.openWithProjects();

  await expect(Picker.sheet()).toContainText(
    'most recently updated Projects. Following any Project narrows this',
  );
  await expect(Picker.summary()).toContainText(
    'Showing your 10 most recently updated Projects',
  );
  await expect(Picker.available()).toHaveCount(10);
  await expect(
    Picker.sheet().getByRole('heading', { level: 4, name: 'Followed' }),
  ).toBeVisible();
});

test('following a Project marks it, survives a reload, and unfollowing clears it', async () => {
  await Picker.openWithProjects();

  await Picker.available()
    .first()
    .getByRole('button', { name: /^Follow/u })
    .click();

  await expect(Picker.followed()).toHaveCount(1);
  await expect(Picker.followed().first()).toContainText('Synthetic Project 1');
  await expect(Picker.available().first()).toContainText('Followed');
  await expect(Picker.summary()).toContainText('1 followed');
  await expect(Picker.sheet()).toContainText(
    'Dash shows only the Projects you follow',
  );
  await expect(Picker.sheet()).toContainText(
    'Saved. Dash reads this connection',
  );

  await page.reload();
  await page.getByRole('button', { name: 'Track new' }).click();
  await expect(Picker.summary()).toContainText('1 followed');

  await Picker.summary().click();
  await Picker.followed()
    .first()
    .getByRole('button', { name: /^Unfollow/u })
    .click();

  await expect(Picker.followed()).toHaveCount(0);
  await expect(Picker.summary()).toContainText(
    'Showing your 10 most recently updated Projects',
  );
  await expect(Picker.sheet()).toContainText('You follow nothing on');
});

test('older Projects load on request', async () => {
  await Picker.openWithProjects();

  await Picker.sheet()
    .getByRole('button', { name: 'Show older Projects' })
    .click();

  await expect(Picker.available()).toHaveCount(12);
  await expect(
    Picker.sheet().getByRole('button', { name: 'Show older Projects' }),
  ).toHaveCount(0);
});

test('every owned connection of the GitHub feed gets a picker, and a personal one without a Projects token shows the token notice linking to Settings', async () => {
  await Picker.open('ada');

  await expect(
    Picker.sheet()
      .getByRole('list', { name: 'GitHub connections to follow from' })
      .getByRole('listitem')
      .filter({ has: page.getByText('night-shift', { exact: true }) }),
  ).not.toHaveCount(0);
  await expect(Picker.connection('ada')).toContainText(
    'need a Projects token of yours',
  );
  await Picker.connection('ada')
    .getByRole('link', { name: /Settings → GitHub/u })
    .click();
  await expect(page).toHaveURL(/\/settings\/github$/u);
});

for (const mode of ['light', 'dark'] as const) {
  test(`at 390 px in ${mode} mode the sheet is full-screen, does not scroll sideways and every control is a 44 px target`, async ({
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

    await Picker.openWithProjects();
    await expect(page.locator('html')).toHaveAttribute('data-mode', mode);
    const box = await Picker.sheet().boundingBox();
    expect(box?.width).toBe(mobile.width);
    expect(box?.height).toBe(mobile.height);

    expect(await Picker.overflow()).toBeLessThanOrEqual(0);
    expect(await Picker.smallControls()).toEqual([]);

    page = original;
    await context.close();
  });
}
