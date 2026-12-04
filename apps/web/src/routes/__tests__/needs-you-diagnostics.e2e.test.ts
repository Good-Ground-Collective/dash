import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

test.describe.configure({ mode: 'serial' });

let missionControl = '';

class Diagnostics {
  static async signIn(page: Page): Promise<void> {
    await page.request.post(`${missionControl}/api/auth/__stub/reset`);
    await page.request.post(`${missionControl}/api/auth/__stub/sign-in`);
  }

  static panel(page: Page) {
    return page.getByRole('region', { name: 'Needs you diagnostics' });
  }

  static row(page: Page, text: string) {
    return Diagnostics.panel(page)
      .getByRole('listitem')
      .filter({ hasText: text });
  }

  /** Every request the page makes to Mission Control, by method and path, from the moment it is called. */
  static recordMissionControl(page: Page): { method: string; path: string }[] {
    const requests: { method: string; path: string }[] = [];
    page.on('request', (request) => {
      if (request.url().startsWith(missionControl)) {
        requests.push({
          method: request.method(),
          path: new URL(request.url()).pathname,
        });
      }
    });
    return requests;
  }

  /** Whether a write to `path` could change what Needs you holds: its own routes and the mention overrides. The app shell's own writes, such as syncing the browser's time zone, can't. */
  static changesNeedsYou(path: string): boolean {
    return /\/(?:api\/)?(?:needs-you|mentions)(?:\/|$)/u.test(path);
  }

  static async scrollsSideways(page: Page): Promise<boolean> {
    return page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
  }
}

test.beforeAll(async ({}, testInfo) => {
  missionControl = projectSettingsSchema.parse(
    testInfo.project.metadata,
  ).missionControlUrl;
});

test('shows considered against raised for each source at the top, matching the candidates listed', async ({
  page,
}) => {
  await Diagnostics.signIn(page);
  await page.goto('/settings/needs-you-diagnostics');

  const candidates = Diagnostics.panel(page).getByRole('list', {
    name: 'Candidates, newest first',
  });
  await expect(candidates.getByRole('listitem')).toHaveCount(7);
  await expect(
    candidates.getByRole('listitem').filter({ hasText: 'Agent question' }),
  ).toHaveCount(2);
  await expect(
    candidates.getByRole('listitem').filter({ hasText: 'Mention' }),
  ).toHaveCount(2);
  await expect(
    candidates.getByRole('listitem').filter({ hasText: 'Major break' }),
  ).toHaveCount(3);
  const summary = page.getByRole('list', {
    name: 'Considered and raised, by source',
  });
  await expect(summary.getByRole('listitem')).toHaveText([
    /Agent questions\s*2 considered, 2 raised/u,
    /Mentions\s*2 considered, 1 raised/u,
    /Major breaks\s*3 considered, 1 raised/u,
  ]);
});

test('lists each candidate newest first with its outcome and reason in plain words', async ({
  page,
}) => {
  await Diagnostics.signIn(page);
  await page.goto('/settings/needs-you-diagnostics');

  const candidates = page.getByRole('list', {
    name: 'Candidates, newest first',
  });
  await expect(candidates.getByRole('listitem')).toHaveCount(7);
  await expect(candidates.getByRole('listitem').first()).toContainText(
    'acme-widgets/storefront · ci',
  );
  await expect(candidates.getByRole('listitem').last()).toContainText(
    'acme-widgets/storefront · deploy',
  );

  const raised = Diagnostics.row(page, 'acme-widgets/storefront · ci');
  await expect(raised).toContainText('Raised');
  await expect(raised).toContainText(
    'Raised: your watched-check rule “ci” in acme-* matches this workflow',
  );
  const turnedAway = Diagnostics.row(page, 'acme-widgets/storefront · lint');
  await expect(turnedAway).toContainText('Not raised');
  await expect(turnedAway).toContainText(
    'Not raised: no watched-check rule matches this workflow',
  );
  await expect(
    Diagnostics.row(page, 'Which database should the migration target?'),
  ).toContainText('Open: the agent is waiting on you');
  await expect(
    Diagnostics.row(page, 'Ship the draft or wait for review?'),
  ).toContainText('Closed: the agent’s session ended');
  await expect(
    Diagnostics.row(page, 'acme-widgets/storefront · deploy'),
  ).toContainText('(still running, skipped or cancelled)');
});

test('shows a mention’s probability against the threshold, or why it was not judged', async ({
  page,
}) => {
  await Diagnostics.signIn(page);
  await page.goto('/settings/needs-you-diagnostics');

  const below = Diagnostics.row(page, 'acme-widgets/storefront#3 Fix the cart');
  await expect(below).toContainText('Probability 64% · threshold 70%');
  await expect(below).toContainText('Not raised');
  const unjudged = Diagnostics.row(page, 'DL-10 Synthetic task');
  await expect(unjudged).toContainText(
    'Not judged: the monthly budget was used up',
  );
  await expect(
    unjudged.getByRole('link', { name: 'Open in Jira' }),
  ).toBeVisible();
});

test('links a mention to Filtered mentions, where the call can be overruled', async ({
  page,
}) => {
  await Diagnostics.signIn(page);
  await page.goto('/settings/needs-you-diagnostics');

  await Diagnostics.row(page, 'acme-widgets/storefront#3 Fix the cart')
    .getByRole('link', { name: 'Filtered mentions' })
    .click();

  await expect(page).toHaveURL('/settings/filtered-mentions');
});

test('counts the kinds no longer raised, each with where it lives now', async ({
  page,
}) => {
  await Diagnostics.signIn(page);
  await page.goto('/settings/needs-you-diagnostics');

  const retired = page.getByRole('region', { name: 'No longer in Needs you' });
  await expect(retired.getByRole('listitem')).toHaveCount(5);
  await expect(
    retired.getByRole('listitem').filter({ hasText: 'Review requests' }),
  ).toContainText('3 in 7 days');
  await expect(
    retired.getByRole('listitem').filter({ hasText: 'Jira due dates' }),
  ).toContainText('Dash no longer reads Jira due dates');
  await expect(
    retired.getByRole('link', { name: 'Agents page' }),
  ).toHaveAttribute('href', '/agents');
  await expect(
    retired.getByRole('link', { name: 'Objectives page' }),
  ).toHaveAttribute('href', '/objectives');
  await expect(
    retired.getByRole('link', { name: 'GitHub page' }).first(),
  ).toHaveAttribute('href', '/github');
});

test('is read-only: nothing on the page changes what Needs you holds', async ({
  page,
}) => {
  await Diagnostics.signIn(page);
  const requests = Diagnostics.recordMissionControl(page);
  await page.goto('/settings/needs-you-diagnostics');
  await expect(
    Diagnostics.panel(page).getByRole('listitem').first(),
  ).toBeVisible();

  await expect(Diagnostics.panel(page).getByRole('button')).toHaveCount(0);
  await Diagnostics.row(page, 'acme-widgets/storefront#3 Fix the cart')
    .getByRole('link', { name: 'Filtered mentions' })
    .click();
  await expect(page).toHaveURL('/settings/filtered-mentions');

  expect(requests.map(({ path }) => path)).toContain('/needs-you/diagnostics');
  expect(
    requests.filter(
      ({ method, path }) =>
        method !== 'GET' && Diagnostics.changesNeedsYou(path),
    ),
  ).toEqual([]);
});

test('tells nothing considered apart from considered and not raised', async ({
  page,
}) => {
  await Diagnostics.signIn(page);
  await page.request.post(
    `${missionControl}/needs-you/__stub/nothing-considered`,
  );
  await page.goto('/settings/needs-you-diagnostics');

  const summary = page.getByRole('list', {
    name: 'Considered and raised, by source',
  });
  await expect(summary.getByRole('listitem')).toHaveText([
    /Agent questions\s*Nothing considered/u,
    /Mentions\s*Nothing considered/u,
    /Major breaks\s*Nothing considered/u,
  ]);
  await expect(Diagnostics.panel(page)).toContainText(
    'Nothing was considered in the last 7 days',
  );
  await expect(Diagnostics.panel(page)).toContainText(
    'Recording started with this release; earlier decisions aren’t shown.',
  );
});

test('fits a 390 px phone without scrolling sideways, with tap targets of 44 px', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await Diagnostics.signIn(page);
  await page.goto('/settings/needs-you-diagnostics');
  await expect(
    Diagnostics.panel(page).getByRole('listitem').first(),
  ).toBeVisible();

  expect(await Diagnostics.scrollsSideways(page)).toBe(false);
  const links = Diagnostics.panel(page).getByRole('link');
  for (const link of await links.all()) {
    const box = await link.boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
  }
});
