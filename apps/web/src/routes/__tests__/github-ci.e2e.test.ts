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

  static tile(name: string): ReturnType<Page['getByRole']> {
    return page.getByRole('button', { name: new RegExp(`^${name}`, 'u') });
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

test('a square opens its repository’s checks, watched first, and the slide-out closes three ways', async () => {
  await Ci.scenario('ci-states');
  await page.goto('/github?tab=ci');

  const square = page.getByRole('button', {
    name: 'acme-labs/web: Deploy to Staging failing',
  });
  const sheet = page.getByRole('dialog', { name: 'acme-labs/web' });

  await square.click();
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole('heading', { level: 3 })).toHaveText([
    'Watched',
    'Not watched',
  ]);
  const titles = await sheet
    .getByRole('listitem')
    .locator('.title')
    .allTextContents();
  expect(titles).toEqual([
    'Deploy to Staging',
    'codecov/patch',
    'build',
    'Lighthouse CI',
  ]);
  await expect(
    sheet.getByRole('link', { name: 'Open Deploy to Staging on GitHub' }),
  ).toHaveAttribute(
    'href',
    'https://github.com/acme-labs/web/commit/c0ffee2/checks',
  );

  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  await expect(square).toBeFocused();

  await square.click();
  await sheet.getByRole('button', { name: 'Close' }).click();
  await expect(sheet).toBeHidden();
  await expect(square).toBeFocused();

  await square.click();
  await page.mouse.click(8, 8);
  await expect(sheet).toBeHidden();
  await expect(square).toBeFocused();
});

test('the tiles open their lists, with how long unwatched checks have failed', async () => {
  await Ci.scenario('ci-states');
  await page.goto('/github?tab=ci');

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
  await expect(
    page.getByRole('dialog', { name: 'Show sync freshness on the dashboard' }),
  ).toContainText('2 of 6 failing');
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
  await page.goto('/github?tab=ci');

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
