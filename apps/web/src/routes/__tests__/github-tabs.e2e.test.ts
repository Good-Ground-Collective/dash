import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { phone } from './support/layout/tap-targets.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

test.describe.configure({ mode: 'serial' });

let page: Page;

/** The GitHub page's regions, by heading. */
class Feed {
  static group(name: string): ReturnType<Page['getByRole']> {
    return page.getByRole('region', { name, exact: true });
  }
}

test.beforeAll(async ({ browser, baseURL }, testInfo) => {
  const missionControl = projectSettingsSchema.parse(
    testInfo.project.metadata,
  ).missionControlUrl;
  const context = await browser.newContext({ baseURL: baseURL ?? '' });
  page = await context.newPage();
  await page.request.post(`${missionControl}/api/auth/__stub/reset`);
  await page.request.post(`${missionControl}/api/auth/__stub/sign-in`);
  await page.request.post(
    `${missionControl}/integrations/github/__stub/feed?name=populated`,
  );
});

test('the tabs are links with counts, and the active one survives a reload', async () => {
  await page.goto('/github');
  const tabs = page.getByRole('navigation', { name: 'GitHub views' });
  await expect(
    tabs.getByRole('link', { name: /^Review requests/u }),
  ).toHaveAttribute('aria-current', 'page');
  await expect(
    tabs.getByRole('link', { name: /^Review requests/u }),
  ).toHaveText(/^Review requests\s*4\s*in total$/u);
  await expect(tabs.getByRole('link', { name: /^My PRs/u })).toHaveText(
    /^My PRs\s*3\s*in total$/u,
  );
  await expect(tabs.getByRole('link', { name: /^Assigned/u })).toHaveText(
    /^Assigned\s*2\s*in total$/u,
  );
  await expect(tabs.getByRole('link', { name: /^CI/u })).toHaveText(
    /^CI\s*2\s*in total$/u,
  );

  await tabs.getByRole('link', { name: /^My PRs/u }).click();
  await expect(page).toHaveURL('/github?tab=mine');
  await page.reload();
  await expect(tabs.getByRole('link', { name: /^My PRs/u })).toHaveAttribute(
    'aria-current',
    'page',
  );
});

test('at 390 px each selected tab is scrolled fully into view, with no label clipped', async () => {
  await page.setViewportSize(phone);
  const tabs = page.getByRole('navigation', { name: 'GitHub views' });

  for (const [key, label] of [
    ['review', /^Review requests/u],
    ['mine', /^My PRs/u],
    ['assigned', /^Assigned/u],
    ['ci', /^CI/u],
    ['review', /^Review requests/u],
  ] as const) {
    await page.goto(`/github?tab=${key}`);
    const selected = tabs.getByRole('link', { name: label });
    await expect(selected).toHaveAttribute('aria-current', 'page');

    await expect
      .poll(async () => {
        const [strip, tab] = await Promise.all([
          tabs.boundingBox(),
          selected.boundingBox(),
        ]);
        if (strip === null || tab === null) return false;
        return (
          tab.x >= strip.x - 0.5 &&
          tab.x + tab.width <= strip.x + strip.width + 0.5
        );
      })
      .toBe(true);
    const clipped = await tabs
      .getByRole('link')
      .evaluateAll((links) =>
        links.filter((link) => link.scrollWidth > link.clientWidth),
      );
    expect(clipped).toHaveLength(0);
  }
  await page.setViewportSize({ width: 1280, height: 720 });
});

test('My PRs groups pull requests by what they need and hides empty groups', async () => {
  await page.goto('/github?tab=mine');

  await expect(
    Feed.group('Changes requested').getByRole('link', {
      name: /Show sync freshness on the dashboard/u,
    }),
  ).toHaveAttribute('href', 'https://github.com/acme-labs/web/pull/90');
  await expect(Feed.group('Ready to merge')).toContainText(
    'Retry webhooks with backoff',
  );
  await expect(Feed.group('Waiting on review')).toContainText(
    'Pin the runner image',
  );
  await expect(
    page.getByRole('region', { name: 'Checks failing', exact: true }),
  ).toHaveCount(0);
});

test('Assigned lists assigned issues, each opening GitHub in a new tab', async () => {
  await page.goto('/github?tab=assigned');

  const issue = Feed.group('Assigned issues').getByRole('link', {
    name: /Dark mode flickers on first load/u,
  });
  await expect(issue).toHaveAttribute('target', '_blank');
  await expect(Feed.group('Assigned issues').getByRole('listitem')).toHaveCount(
    2,
  );
});

test('the account filter and the tab combine, each surviving the other', async () => {
  await page.goto('/github?tab=assigned');
  const filter = page.getByRole('navigation', { name: 'Filter by account' });
  await filter.getByRole('link', { name: 'night-shift' }).click();

  await expect(page).toHaveURL('/github?account=night-shift&tab=assigned');
  await expect(Feed.group('Assigned issues').getByRole('listitem')).toHaveCount(
    1,
  );
  await page.reload();
  await expect(
    filter.getByRole('link', { name: 'night-shift' }),
  ).toHaveAttribute('aria-current', 'page');
  await expect(Feed.group('Assigned issues')).toContainText(
    'Document the on-call handover',
  );
  await expect(Feed.group('Assigned issues')).not.toContainText('Dark mode');

  const tabs = page.getByRole('navigation', { name: 'GitHub views' });
  await tabs.getByRole('link', { name: /^Review requests/u }).click();
  await expect(page).toHaveURL('/github?account=night-shift&tab=review');
  await expect(Feed.group('Needs a human').getByRole('listitem')).toHaveCount(
    1,
  );
  await expect(Feed.group('Bot approved / skim')).toHaveCount(0);
  await expect(Feed.group('Waiting on author')).toHaveCount(0);

  await filter.getByRole('link', { name: 'All accounts' }).click();
  await expect(page).toHaveURL('/github?tab=review');
  await expect(Feed.group('Needs a human').getByRole('listitem')).toHaveCount(
    2,
  );
  await expect(
    Feed.group('Bot approved / skim').getByRole('listitem'),
  ).toHaveCount(1);
  await expect(
    Feed.group('Waiting on author').getByRole('listitem'),
  ).toHaveCount(1);
});

test('the header’s relative time moves on after a minute without a reload', async () => {
  await page.clock.install();
  await page.goto('/github');
  const header = page.getByText(/accounts · reconciled/u);
  await expect(header).toHaveText('3 accounts · reconciled 4 minutes ago');

  await page.clock.fastForward('01:00');
  await expect(header).toHaveText('3 accounts · reconciled 5 minutes ago');
});

test('an unknown account shows everything and says so', async () => {
  await page.goto('/github?account=nobody&tab=mine');

  await expect(
    page.getByText('No connection is called “nobody”'),
  ).toBeVisible();
  await expect(Feed.group('Ready to merge').getByRole('listitem')).toHaveCount(
    1,
  );
  await page.getByRole('link', { name: 'Clear the filter' }).click();
  await expect(page).toHaveURL('/github?tab=mine');
});

test('the My PRs pill opens the failing checks, and the title still links to GitHub', async () => {
  await page.goto('/github?tab=mine');
  const pill = page.getByRole('button', { name: /2 checks failing/u });
  await pill.click();

  await expect(page.getByRole('dialog', { name: 'build' })).toContainText(
    '1 of 2',
  );
  await page.keyboard.press('Escape');
  await expect(pill).toBeFocused();
  await expect(
    page.getByRole('link', { name: /Show sync freshness on the dashboard/u }),
  ).toHaveAttribute('href', 'https://github.com/acme-labs/web/pull/90');
});

test('feed pills keep one line and their natural height, centred beside each other, at 1280 and 390 px', async () => {
  for (const viewport of [{ width: 1280, height: 720 }, phone]) {
    await page.setViewportSize(viewport);
    await page.goto('/github?tab=mine');
    const badges = page
      .getByRole('listitem')
      .filter({ hasText: 'Show sync freshness on the dashboard' })
      .locator('[data-part="status-badge"]');
    expect(await badges.count()).toBeGreaterThan(1);
    const boxes = await badges.evaluateAll((nodes) =>
      nodes.map((node) => {
        const { top, height } = node.getBoundingClientRect();
        const style = getComputedStyle(node);
        return {
          height,
          centre: top + height / 2,
          lineHeight: Number.parseFloat(style.lineHeight),
          nowrap: style.whiteSpace === 'nowrap',
        };
      }),
    );
    for (const box of boxes) {
      expect(box.nowrap).toBe(true);
      expect(box.height).toBeLessThan(box.lineHeight * 2);
      expect(Math.abs(box.centre - boxes[0]!.centre)).toBeLessThanOrEqual(1);
    }
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
  }
  await page.setViewportSize({ width: 1280, height: 720 });
});

test('the Review requests pill opens one stand-in check, since the feed names none', async () => {
  await page.goto('/github?tab=review');
  const pill = page.getByRole('button', { name: /1 check failing/u });
  await pill.click();

  await expect(
    page.getByRole('dialog', { name: 'Failing checks' }),
  ).toContainText('The feed does not include per-check detail');
  await page.keyboard.press('Escape');
  await expect(pill).toBeFocused();
});

test('authors show their GitHub photo, or initials when there is none or it fails to load', async () => {
  await page.goto('/github');
  const search = page.getByRole('link', {
    name: /Rate-limit the public search/u,
  });

  const photo = search.locator('.person-avatar img');
  await expect(photo).toBeVisible();
  await expect(photo).toHaveAttribute('alt', '');
  await expect(photo).toHaveAttribute('loading', 'lazy');
  await expect(photo).toHaveAttribute('width', '20');
  await expect
    .poll(() => photo.evaluate((image: HTMLImageElement) => image.naturalWidth))
    .toBeGreaterThan(0);

  await expect(
    page
      .getByRole('link', { name: /Rotate the staging deploy key/u })
      .locator('.person-avatar'),
  ).toHaveText('M');

  await page.route('**/__stub/avatars/grace.svg', (route) => route.abort());
  await page.reload();
  await expect(search.locator('.person-avatar')).toHaveText('G');
  await expect(search.locator('img')).toHaveCount(0);
  await page.unroute('**/__stub/avatars/grace.svg');
});

test('a feed row link names its author once, since the avatar beside the name is decorative', async () => {
  await page.goto('/github');
  const search = page.getByRole('link', {
    name: /Rate-limit the public search/u,
  });

  await expect(search).toHaveAccessibleName(/\bby grace\b/u);
  await expect(search).not.toHaveAccessibleName(/grace[\s\S]*grace/u);
  await expect(search.getByRole('img')).toHaveCount(0);
});
