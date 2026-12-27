import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

test.describe.configure({ mode: 'serial' });

let page: Page;
let missionControl = '';

/** Drives the stub's GitHub state and finds the feed on the page. */
class Feed {
  static async scenario(name: string): Promise<void> {
    await page.request.post(
      `${missionControl}/integrations/github/__stub/feed?name=${name}`,
    );
  }

  /** Which agent sessions Mission Control reports, apart from GitHub. */
  static async sessions(name: 'empty' | 'finished'): Promise<void> {
    await page.request.post(
      `${missionControl}/api/agents/__stub/scenario?name=${name}`,
    );
  }

  static needsYou(): ReturnType<Page['getByRole']> {
    return page.getByRole('region', { name: 'Needs you', exact: true });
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

test.beforeEach(async () => {
  await Feed.scenario('populated');
  await Feed.sessions('empty');
});

test('before any connection, the GitHub page points to Connect GitHub and home does not need it', async () => {
  await Feed.scenario('not-connected');

  await page.goto('/github');
  await expect(page.getByText('GitHub isn’t connected yet')).toBeVisible();
  await expect(
    page.getByRole('link', { name: 'Connect GitHub' }).last(),
  ).toHaveAttribute('href', '/setup/github');

  await page.goto('/');
  await expect(page.getByText('Nothing needs you')).toBeVisible();
  const since = page.getByRole('region', { name: 'Since yesterday' });
  await expect(since).toContainText('No GitHub activity to show');
  await expect(since).not.toContainText('Nothing merged');
  await expect(since.getByRole('link')).toHaveCount(0);
});

test('while the first read runs, the GitHub page says so', async () => {
  await Feed.scenario('first-sync');

  await page.goto('/github');
  await expect(page.getByRole('status')).toContainText(
    'Reading GitHub for the first time',
  );
  await expect(page.getByText('First sync in progress')).toBeVisible();
});

test('a connected account with nothing to do shows each tab’s empty state', async () => {
  await Feed.scenario('empty');

  await page.goto('/github?tab=review');
  await expect(Feed.group('Review requests')).toContainText(
    'Nothing is waiting on your review.',
  );
  await page.goto('/github?tab=mine');
  await expect(Feed.group('My pull requests')).toContainText(
    'You have no open pull requests.',
  );
  await page.goto('/github?tab=assigned');
  await expect(Feed.group('Assigned issues')).toContainText(
    'No open issues are assigned to you.',
  );
});

test('home keeps review requests and failing pull requests out of Needs you, and lists what merged since yesterday, each opening GitHub', async () => {
  await page.goto('/');

  const needsYou = Feed.needsYou();
  await expect(needsYou).toContainText('Nothing needs you');
  await expect(needsYou).not.toContainText('Rate-limit the public search');
  await expect(needsYou).not.toContainText('Show sync freshness');

  const since = page.getByRole('region', { name: 'Since yesterday' });
  await page.evaluate(() => {
    localStorage.clear();
  });
  await page.reload();
  await expect(since.getByRole('button')).toHaveCount(2);
  await expect(since).toContainText('Other merges');
  await expect(since).toContainText('1 merged');
  await expect(since).toContainText('1 release');
  await since.getByRole('button', { name: /^Other merges/u }).click();
  await expect(
    since.getByRole('link', { name: /Cache the objectives read/u }),
  ).toHaveAttribute('href', 'https://github.com/acme-labs/api/pull/409');
  await expect(since).toContainText('Merged');
  await since.getByRole('button', { name: /^Releases/u }).click();
  await expect(
    since.getByRole('link', { name: /API 2\.4\.0/u }),
  ).toHaveAttribute(
    'href',
    'https://github.com/acme-labs/api/releases/tag/v2.4.0',
  );
  await expect(since).toContainText('Shipped');
  await expect(since).not.toContainText('Retire the old settings tabs');
  await expect(since).not.toContainText('Web 1.9.0');
  await page.evaluate(() => {
    localStorage.clear();
  });
});

test('Needs you says so when nothing waits on you', async () => {
  await Feed.scenario('empty');
  await page.goto('/');

  await expect(Feed.needsYou()).toContainText('Nothing needs you');
  await expect(
    page.getByRole('region', { name: 'Since yesterday' }),
  ).toContainText('Nothing merged, released or finished in the last 24 hours');
});

test('the GitHub page lists review requests oldest first with checks, freshness and the last error', async () => {
  await page.goto('/github');

  const needsHuman = Feed.group('Needs a human').getByRole('listitem');
  await expect(needsHuman).toHaveCount(2);
  await expect(needsHuman.first()).toContainText('Drop the legacy export job');
  await expect(needsHuman.first()).toContainText('1 check failing');
  await expect(needsHuman.first()).toContainText('Bot review outdated');
  await expect(needsHuman.first()).toContainText('L · 9 files');
  await expect(needsHuman.last()).toContainText(
    'Rotate the staging deploy key',
  );
  const approved = Feed.group('Bot approved / skim').getByRole('listitem');
  await expect(approved).toHaveCount(1);
  await expect(approved.first()).toContainText('Rate-limit the public search');
  await expect(approved.first()).toContainText('Checks pass');
  await expect(approved.first()).toContainText('Bot approved');
  const waiting = Feed.group('Waiting on author').getByRole('listitem');
  await expect(waiting).toHaveCount(1);
  await expect(waiting.first()).toContainText('Move settings to the new form');
  await expect(waiting.first()).toContainText('Bot asked for changes');
  await expect(
    page.getByText('4 accounts · reconciled 4 minutes ago'),
  ).toBeVisible();
  const freshness = page.getByRole('list', { name: 'Connection freshness' });
  await expect(freshness).toContainText('Synced 4 minutes ago');
  await expect(freshness).toContainText('Synced 3 hours ago');
  const warning = page
    .getByRole('status')
    .filter({ hasText: 'Dash couldn’t read night-shift' });
  await expect(warning).toContainText('rate-limited');
});

test('a connection whose last read hit a cap says only recent items show', async () => {
  await Feed.scenario('truncated');
  await page.goto('/github');

  const freshness = page.getByRole('list', { name: 'Connection freshness' });
  await expect(freshness).toContainText(
    'Showing the most recent items for acme-labs',
  );
  await expect(freshness).not.toContainText(
    'Showing the most recent items for night-shift',
  );

  await Feed.scenario('populated');
  await page.goto('/github');
  await expect(freshness).not.toContainText('Showing the most recent items');
});

test('the feed fits a phone without scrolling sideways', async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of [
    '/',
    '/github?tab=review',
    '/github?tab=mine',
    '/github?tab=assigned',
    '/github?tab=ci',
    '/settings',
  ]) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    expect(await Feed.overflow()).toBeLessThanOrEqual(0);
  }
  await page.goto('/github');
  const tabs = page
    .getByRole('navigation', { name: 'GitHub views' })
    .getByRole('link');
  for (const tab of await tabs.all()) {
    expect((await tab.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  }
  await page.setViewportSize({ width: 1280, height: 800 });
});

test('the last rows scroll clear of the Needs you pill', async () => {
  const pill = page.getByRole('button', { name: /^Needs you/u });
  for (const width of [1167, 390]) {
    await page.setViewportSize({ width, height: 800 });
    for (const path of [
      '/',
      '/github?tab=review',
      '/github?tab=mine',
      '/github?tab=assigned',
    ]) {
      await page.goto(path);
      const last = page.getByRole('main').getByRole('listitem').last();
      const pillTop = (await pill.boundingBox())?.y ?? 0;
      await expect
        .poll(() =>
          last.evaluate((row) => {
            window.scrollTo(0, document.documentElement.scrollHeight);
            return row.getBoundingClientRect().bottom;
          }),
        )
        .toBeLessThan(pillTop);
    }
  }
  await page.setViewportSize({ width: 1280, height: 800 });
});

test('beside the sidebar the Needs you button leaves the feed uncovered', async () => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  const button = await page
    .getByRole('button', { name: /^Needs you/u })
    .boundingBox();
  const main = await page.getByRole('main').boundingBox();

  expect(button).not.toBeNull();
  expect(main).not.toBeNull();
  expect((button?.x ?? 0) + (button?.width ?? 0)).toBeLessThanOrEqual(
    main?.x ?? 0,
  );
});

test('Settings › GitHub lists owned installs with where to manage them', async () => {
  await page.request.post(
    `${missionControl}/integrations/github/__stub/scenario?name=linked`,
  );
  await page.goto('/settings/integrations/github');

  const connections = page.getByRole('region', { name: 'Accounts' });
  const installs = connections.getByRole('list', { name: 'GitHub installs' });
  await expect(installs.getByRole('listitem')).toHaveCount(3);
  await expect(installs).toContainText('Synced 4 minutes ago');
  await expect(
    installs.getByRole('listitem').filter({ hasText: 'ada' }),
  ).toContainText('No token yet');
  await expect(
    installs.getByRole('listitem').filter({ hasText: 'acme-labs' }),
  ).not.toContainText('Projects token');
  await expect(installs).toContainText('rate-limited');
  await expect(
    connections.getByRole('link', { name: 'Manage on GitHub acme-labs' }),
  ).toHaveAttribute(
    'href',
    /^https:\/\/github\.com\/settings\/installations\/\d+$/u,
  );
  await expect(
    connections.getByRole('link', { name: 'Add another account' }),
  ).toHaveAttribute('href', /\/integrations\/github\/__stub\/pick/u);
  await expect(
    connections.getByRole('region', { name: 'Guest access' }),
  ).toBeVisible();
});

test('when the feed fails, home still renders with an inline error', async () => {
  await Feed.scenario('failing');

  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  const since = page.getByRole('region', { name: 'Since yesterday' });
  await expect(since).toContainText('GitHub activity didn’t load');
  await expect(since).not.toContainText('Nothing merged');
  await expect(since.locator('[data-group]')).toHaveCount(0);
  await page.goto('/github');
  await expect(
    page.getByRole('status').filter({ hasText: 'GitHub activity didn’t load' }),
  ).toBeVisible();
  await page.goto('/settings/integrations/github');
  await expect(page.getByRole('region', { name: 'Accounts' })).toContainText(
    'didn’t list your connections',
  );
});

test('a signed-out visitor is sent to sign in from the GitHub page', async () => {
  await page.request.post(`${missionControl}/api/auth/__stub/reset`);
  await page.goto('/github');

  await expect(page).toHaveURL('/sign-in');
});
