import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

test.describe.configure({ mode: 'serial' });

let page: Page;
let missionControl = '';

/** Drives the stub's GitHub state and finds the CI tab's parts on the page. */
class Ci {
  static async scenario(name: string): Promise<void> {
    await page.request.post(
      `${missionControl}/integrations/github/__stub/feed?name=${name}`,
    );
  }

  /** Opens the CI tab and waits for hydration, before which a click does nothing. */
  static async open(): Promise<void> {
    await page.goto('/github?tab=ci');
    await page.waitForLoadState('networkidle');
  }

  static tile(name: string): ReturnType<Page['getByRole']> {
    return page.getByRole('button', { name: new RegExp(`^${name}`, 'u') });
  }

  static square(name: string): ReturnType<Page['getByRole']> {
    return page.getByRole('button', { name });
  }

  static group(name: string): ReturnType<Page['getByRole']> {
    return page.getByRole('region', { name, exact: true });
  }

  static async overflow(): Promise<number> {
    return page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );
  }
}

test.beforeAll(async ({ browser, baseURL }, testInfo) => {
  missionControl = projectSettingsSchema.parse(
    testInfo.project.metadata,
  ).missionControlUrl;
  const context = await browser.newContext({ baseURL: baseURL ?? '' });
  page = await context.newPage();
  await page.request.post(`${missionControl}/api/auth/__stub/reset`);
  await page.request.post(`${missionControl}/api/auth/__stub/sign-in`);
});

test('the CI tab counts failures and lays out tiles, squares and side panels', async () => {
  await Ci.scenario('ci-states');
  await page.goto('/github?tab=ci');

  const tabs = page.getByRole('navigation', { name: 'GitHub views' });
  await expect(tabs.getByRole('link', { name: /^CI/u })).toHaveText(
    /^CI\s*2\s*in total$/u,
  );
  await expect(tabs.getByRole('link', { name: /^CI/u })).toHaveAttribute(
    'aria-current',
    'page',
  );

  await expect(Ci.tile('Watched checks failing')).toContainText(
    'on 1 default branch',
  );
  await expect(Ci.tile('Your PRs failing')).toContainText('of 3 open');
  await expect(Ci.tile('Running')).toContainText('1');
  await expect(Ci.tile('Not watched, failing')).toContainText('2');

  for (const name of [
    'acme-labs/web: Deploy to Staging failing',
    'night-shift/ops: Deploy to Staging running',
    'acme-labs/api: passing',
    'acme-labs/docs: nothing watched',
  ]) {
    await expect(page.getByRole('button', { name, exact: true })).toBeVisible();
  }
  await expect(page.getByRole('list', { name: 'Legend' })).toContainText(
    'Nothing watched',
  );

  const needsLook = Ci.group('Needs a look');
  await expect(needsLook).toContainText('acme-labs/web · main');
  await expect(needsLook).toContainText('2 of 6 failing');
  await expect(
    needsLook.getByRole('link', { name: 'Watched checks' }),
  ).toHaveAttribute('href', '/settings/watched-checks');

  const releases = Ci.group('Releases today');
  await expect(releases).toContainText('API 3.0.0');
  await expect(releases).not.toContainText('Web 1.9.0');
  await expect(page.getByText('Nightly backup check')).toHaveCount(0);
});

test('no line of a release row starts with a separator dot, however narrow the screen', async () => {
  await Ci.scenario('ci-states');
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/github?tab=ci');

    const separators = Ci.group('Releases today').locator('.separator');
    await expect(separators.first()).toBeVisible();
    const startsLine = await separators.evaluateAll(
      (dots) =>
        dots.filter((dot) => {
          const previous = dot.previousSibling;
          if (previous === null) return true;
          const range = document.createRange();
          range.selectNodeContents(previous);
          const rects = range.getClientRects();
          const lastText = rects[rects.length - 1];
          const dotBox = dot.getBoundingClientRect();
          return (
            lastText === undefined ||
            Math.abs(dotBox.top - lastText.top) > 3 ||
            dotBox.left < lastText.right - 1
          );
        }).length,
    );
    expect(startsLine, `at ${width} px`).toBe(0);
  }
  await page.setViewportSize({ width: 1280, height: 800 });
});

test('a failing square opens the job and restores focus when closed', async () => {
  await Ci.scenario('ci-states');
  await Ci.open();
  const square = Ci.square('acme-labs/web: Deploy to Staging failing');
  await square.click();
  const modal = page.getByRole('dialog', { name: 'Deploy to Staging' });
  await expect(modal).toBeVisible();
  await expect(modal).toContainText('Run #42');
  await expect(modal).toContainText('Deployment failed');
  await expect(modal).toContainText('secret ***');
  await expect(modal.getByRole('link', { name: /Full log/u })).toBeVisible();
  await expect(modal.getByRole('button', { name: /Re-run/u })).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(modal).toBeHidden();
  await expect(square).toBeFocused();
});

test('the tiles open their lists, with how long unwatched checks have failed', async () => {
  await Ci.scenario('ci-states');
  await Ci.open();

  const tile = Ci.tile('Not watched, failing');
  await tile.click();
  const sheet = page.getByRole('dialog', { name: 'Failing, not watched' });
  await expect(sheet).toContainText('failing for 3 days');
  await expect(sheet).toContainText('Lighthouse CI');
  await page.keyboard.press('Escape');
  await expect(tile).toBeFocused();

  await Ci.tile('Your PRs failing').click();
  const pulls = page.getByRole('dialog', {
    name: 'Your PRs with failing checks',
  });
  await expect(pulls).toContainText('Show sync freshness on the dashboard');
  await expect(pulls).toContainText('acme-labs/web#90');
  await expect(pulls).toContainText('build, codecov/patch · 2 of 6 failing');
  await expect(
    pulls.getByRole('link', {
      name: 'Open Show sync freshness on the dashboard on GitHub',
    }),
  ).toHaveAttribute('href', 'https://github.com/acme-labs/web/pull/90/checks');
  await page.keyboard.press('Escape');

  await Ci.group('Needs a look')
    .getByRole('button', { name: /acme-labs\/web#90/u })
    .click();
  await expect(page.getByRole('dialog', { name: 'build' })).toContainText(
    '1 of 2',
  );
});

test('shows permission failures and other checks without logs', async () => {
  await Ci.scenario('ci-states');
  await page.route('**/integrations/github/check-jobs/123', async (route) => {
    await route.fulfill({
      status: 403,
      contentType: 'application/json',
      body: JSON.stringify({ code: 'CHECK_LOGS_FORBIDDEN' }),
    });
  });
  await Ci.open();
  await Ci.square('acme-labs/web: Deploy to Staging failing').click();
  await expect(page.getByRole('dialog')).toContainText(
    "Dash can't read logs for this repo",
  );
  await page.keyboard.press('Escape');
  await page.unroute('**/integrations/github/check-jobs/123');
  await page.route('**/integrations/github/check-jobs/123', async (route) => {
    await route.fulfill({
      status: 429,
      contentType: 'application/json',
      body: JSON.stringify({ code: 'CHECK_LOGS_RATE_LIMITED' }),
    });
  });
  await Ci.square('acme-labs/web: Deploy to Staging failing').click();
  await expect(page.getByRole('dialog')).toContainText(
    'GitHub is rate-limiting Dash; try again shortly',
  );
  await expect(page.getByRole('dialog')).not.toContainText(
    "Dash can't read logs for this repo",
  );
  await page.keyboard.press('Escape');
  await page.unroute('**/integrations/github/check-jobs/123');
  await Ci.tile('Not watched, failing').click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Lighthouse CI' })
    .click();
  const modal = page.getByRole('dialog', { name: 'Lighthouse CI' });
  await expect(modal).toContainText('Performance budget exceeded');
  await expect(modal.getByRole('link', { name: /Full log/u })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
});

test('an account filter shows only that account’s branches', async () => {
  await Ci.scenario('ci-states');
  await page.goto('/github?tab=ci&account=night-shift');

  await expect(
    page.getByRole('button', {
      name: 'night-shift/ops: Deploy to Staging running',
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: /^acme-labs\//u })).toHaveCount(
    0,
  );
  await expect(Ci.tile('Watched checks failing')).toContainText(
    'on 0 default branches',
  );
  await expect(Ci.tile('Running')).toContainText('1');
  await expect(Ci.tile('Not watched, failing')).toContainText('0');
});

test('on a phone the CI tab keeps tiles two by two, tappable squares and full-width sheets', async () => {
  await Ci.scenario('many-repos');
  await page.setViewportSize({ width: 390, height: 844 });
  await Ci.open();

  expect(await Ci.overflow()).toBeLessThanOrEqual(0);

  const settingsLink = Ci.group('Needs a look').getByRole('link', {
    name: 'Watched checks',
  });
  const linkBox = await settingsLink.boundingBox();
  expect(linkBox?.height ?? 0).toBeGreaterThanOrEqual(44);
  expect(linkBox?.width ?? 0).toBeGreaterThanOrEqual(44);

  const ciTab = page
    .getByRole('navigation', { name: 'GitHub views' })
    .getByRole('link', { name: /^CI/u });
  const tabBox = await ciTab.boundingBox();
  expect(tabBox?.x ?? -1).toBeGreaterThanOrEqual(0);
  expect((tabBox?.x ?? 0) + (tabBox?.width ?? 0)).toBeLessThanOrEqual(390);

  const boxes = await Promise.all(
    [
      'Watched checks failing',
      'Your PRs failing',
      'Running',
      'Not watched, failing',
    ].map(async (name) => Ci.tile(name).boundingBox()),
  );
  expect(boxes[0]?.y).toBe(boxes[1]?.y);
  expect(boxes[2]?.y).toBe(boxes[3]?.y);
  expect(boxes[2]?.y ?? 0).toBeGreaterThan(boxes[0]?.y ?? 0);
  expect(boxes[0]?.x ?? 1).toBeLessThan(boxes[1]?.x ?? 0);

  const squares = page.getByRole('list', { name: 'Repos by watched state' });
  await expect(squares.getByRole('button')).toHaveCount(113);
  for (const square of await squares.getByRole('button').all()) {
    const box = await square.boundingBox();
    expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
  }

  await Ci.tile('Not watched, failing').click();
  const sheet = page.getByRole('dialog');
  await expect(sheet).toBeVisible();
  expect((await sheet.boundingBox())?.width).toBe(390);
  expect(await Ci.overflow()).toBeLessThanOrEqual(0);
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 1280, height: 800 });
});

test('the CI tab shows the 101st of the 110 default branches the many-repos stub serves', async () => {
  await Ci.scenario('many-repos');
  await page.goto('/github?tab=ci');

  const squares = page.getByRole('list', { name: 'Repos by watched state' });
  await expect(
    squares.getByRole('button', { name: /^owner-0\/repo-100/u }),
  ).toBeVisible();
});

test('the failure modal stays usable on a phone', async () => {
  await Ci.scenario('ci-states');
  await page.setViewportSize({ width: 390, height: 844 });
  await Ci.open();
  await Ci.square('acme-labs/web: Deploy to Staging failing').click();
  const modal = page.getByRole('dialog', { name: 'Deploy to Staging' });
  await expect(modal).toContainText('Deployment failed');
  await expect(modal).toContainText('Deploy the site');
  await expect(modal).not.toContainText('This deploy moves the staging');
  expect((await modal.boundingBox())?.width).toBe(390);
  expect(await Ci.overflow()).toBeLessThanOrEqual(0);
  const logOverflow = await modal
    .locator('pre')
    .evaluate((element) => element.scrollWidth > element.clientWidth);
  expect(logOverflow).toBe(true);
  const log = modal.locator('pre');
  await log.scrollIntoViewIfNeeded();
  const logBox = await log.boundingBox();
  expect(logBox?.height ?? 0).toBeGreaterThan(40);
  expect((logBox?.y ?? 0) + (logBox?.height ?? 0)).toBeLessThanOrEqual(844);
  const bodyBox = await modal.locator('.body').boundingBox();
  expect(bodyBox?.height ?? 0).toBeGreaterThan(120);
  for (const target of await modal.locator('button, a, summary').all()) {
    expect((await target.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(
      44,
    );
  }
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 1280, height: 800 });
});
