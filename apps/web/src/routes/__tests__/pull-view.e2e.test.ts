import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { phone, TapTargets } from './support/layout/tap-targets.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

test.describe.configure({ mode: 'serial' });

let page: Page;
let missionControl = '';

/** The pull request page for a pull request of the stubbed feed. */
class PullPage {
  static async scenario(name: string): Promise<void> {
    await page.request.post(
      `${missionControl}/integrations/github/__stub/feed?name=${name}`,
    );
  }

  static async details(name: string): Promise<void> {
    await page.request.post(
      `${missionControl}/integrations/github/__stub/pull-details?name=${name}`,
    );
  }

  static async needsYou(name: string): Promise<void> {
    await page.request.post(
      `${missionControl}/api/needs-you/__stub/scenario?name=${name}`,
    );
  }

  static async objectives(name: string): Promise<void> {
    await page.request.post(
      `${missionControl}/objectives/__stub/scenario?name=${name}`,
    );
  }

  static async open(id: string): Promise<void> {
    await page.goto(`/github/pulls/${encodeURIComponent(id)}`);
  }

  static async overflow(): Promise<number> {
    return page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );
  }
}

const reviewRequest = 'acme-labs/api/pull/405';
const myPullRequest = 'acme-labs/web/pull/90';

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
  await page.setViewportSize({ width: 1280, height: 900 });
  await PullPage.scenario('populated');
  await PullPage.details('normal');
  await PullPage.objectives('populated');
  await PullPage.needsYou('empty');
});

test('a review request shows its title, chips, group, checks and reviewers', async () => {
  await PullPage.open(reviewRequest);

  await expect(page).toHaveTitle('Drop the legacy export job · GitHub · Dash');
  await expect(
    page.getByRole('heading', { level: 1, name: 'Drop the legacy export job' }),
  ).toBeVisible();
  await expect(page.getByText('acme-labs/api #405')).toBeVisible();
  await expect(page.getByText('by grace')).toBeVisible();
  await expect(page.getByText(/opened/u)).toBeVisible();
  await expect(
    page.getByRole('link', { name: 'GitHub', exact: true }),
  ).toHaveAttribute('aria-current', 'page');

  const chips = page.getByRole('list', { name: 'Status' });
  await expect(chips).toContainText('1 check failing');
  await expect(chips).toContainText('Bot review outdated');
  await expect(chips).toContainText('L · 9 files');
  await expect(page.getByText('Needs a human')).toBeVisible();
  await expect(
    page.getByText('· Checks failing', { exact: true }),
  ).toBeVisible();

  const checks = page.getByRole('region', { name: 'Checks', exact: true });
  await expect(checks).toContainText('Passing');
  await expect(
    page.getByRole('link', { name: '← Review requests' }),
  ).toHaveAttribute('href', '/github?tab=review');
});

test('Open in GitHub opens the pull request in a new tab', async () => {
  await PullPage.open(reviewRequest);

  const link = page.getByRole('link', {
    name: 'Open in GitHub (opens GitHub)',
  });
  await expect(link).toHaveAttribute(
    'href',
    'https://github.com/acme-labs/api/pull/405',
  );
  await expect(link).toHaveAttribute('target', '_blank');
  const checks = page.getByRole('link', {
    name: 'Checks on GitHub (opens GitHub)',
  });
  await expect(checks).toHaveAttribute(
    'href',
    'https://github.com/acme-labs/api/pull/405/checks',
  );
});

test('the failing-checks button opens the shared check modal, and focus returns to it', async () => {
  await PullPage.open(myPullRequest);

  const button = page.getByRole('button', { name: 'Show failing checks' });
  await button.click();

  const modal = page.getByRole('dialog', { name: 'build' });
  await expect(modal).toContainText('1 of 2');
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(button).toBeFocused();
});

test('an id that is not in the feed answers 404', async () => {
  const response = await page.goto('/github/pulls/PR_nobody');

  expect(response?.status()).toBe(404);
});

test('a feed that did not load shows a notice, not a failed page', async () => {
  await PullPage.scenario('failing');

  const response = await page.goto(
    `/github/pulls/${encodeURIComponent(reviewRequest)}`,
  );

  expect(response?.status()).toBe(200);
  await expect(page.getByRole('status')).toContainText(
    'This pull request didn’t load',
  );
  await expect(page).toHaveTitle('Pull request · GitHub · Dash');
});

test('at 390 px nothing scrolls sideways and the controls are comfortable to tap', async () => {
  await page.setViewportSize(phone);
  await PullPage.open(myPullRequest);

  expect(await PullPage.overflow()).toBeLessThanOrEqual(0);
  await TapTargets.expectTallEnough(
    page.getByRole('link', { name: '← Review requests' }),
  );
  await TapTargets.expectTallEnough(
    page.getByRole('link', { name: /^Open in GitHub/u }),
  );
  await TapTargets.expectTallEnough(
    page.getByRole('button', { name: 'Show failing checks' }),
  );
  await TapTargets.expectTallEnough(
    page.getByRole('link', { name: /^Checks on GitHub/u }),
  );

  await page.getByRole('button', { name: 'Show failing checks' }).click();
  const modal = page.getByRole('dialog', { name: 'build' });
  const box = await modal.boundingBox();
  expect(box?.width ?? 0).toBeGreaterThanOrEqual(phone.width - 1);
  await page.keyboard.press('Escape');
});

test('the conversation lists comments and reviews oldest first, rendered as GitHub shows them', async () => {
  await PullPage.open(reviewRequest);

  const conversation = page.getByRole('region', { name: 'Conversation' });
  const entries = conversation.locator('li.entry');
  await expect(entries).toHaveCount(5);
  await expect(entries.nth(0)).toContainText('grace');
  await expect(entries.nth(0).locator('strong')).toHaveText('bold');
  await expect(entries.nth(0)).not.toContainText('<');
  await expect(entries.nth(1)).toContainText('review-bot');
  await expect(entries.nth(1)).toContainText('Commented');
  await expect(entries.nth(2)).toContainText('ada');
  await expect(entries.nth(3)).toContainText('Approved');
  await expect(entries.nth(0).locator('time')).toHaveAttribute(
    'datetime',
    /^\d{4}-/u,
  );
  await expect(
    entries.nth(0).getByRole('link', { name: /^Comment on GitHub/u }),
  ).toHaveAttribute(
    'href',
    'https://github.com/acme-labs/api/pull/405#issuecomment-1',
  );
  await expect(
    conversation.getByText(
      'GitHub has more on this pull request than Dash shows',
    ),
  ).toHaveCount(0);
});

test('the reviewers panel shows who is asked and who reviewed, marking the bot', async () => {
  await PullPage.open(reviewRequest);

  const reviewers = page.getByRole('region', { name: 'Reviewers' });
  const row = (name: string) =>
    reviewers.getByRole('listitem').filter({ hasText: name });
  await expect(row('ada')).toContainText('Requested');
  await expect(row('acme-labs/platform')).toContainText('team');
  await expect(row('linus')).toHaveCount(2);
  await expect(row('linus').first()).toContainText('Requested');
  await expect(row('linus').last()).toContainText('Approved');
  await expect(row('linus').last()).not.toContainText('bot');
  await expect(row('review-bot')).toContainText('bot');
  await expect(row('review-bot')).toContainText('Commented');
});

test('a truncated conversation says where to read the rest', async () => {
  await PullPage.details('truncated');
  await PullPage.open(reviewRequest);

  await expect(
    page.getByText('GitHub has more on this pull request than Dash shows.'),
  ).toBeVisible();
  const rest = page.getByRole('link', {
    name: 'See the rest on GitHub (opens GitHub)',
  });
  await expect(rest).toHaveAttribute(
    'href',
    'https://github.com/acme-labs/api/pull/405',
  );
  await expect(rest).toHaveAttribute('target', '_blank');
});

for (const [name, message] of [
  ['failing', 'GitHub is not answering right now.'],
  ['rate-limited', 'GitHub rate-limited the read. Try again in a minute.'],
] as const) {
  test(`a live read that is ${name} shows the notice in place of the panels and keeps the stored facts`, async () => {
    await PullPage.details(name);

    const response = await page.goto(
      `/github/pulls/${encodeURIComponent(reviewRequest)}`,
    );

    expect(response?.status()).toBe(200);
    await expect(page.getByRole('status')).toContainText(message);
    await expect(
      page.getByRole('region', { name: 'Conversation' }),
    ).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'Reviewers' })).toHaveCount(
      0,
    );
    await expect(
      page.getByRole('heading', {
        level: 1,
        name: 'Drop the legacy export job',
      }),
    ).toBeVisible();
    await expect(
      page.getByRole('region', { name: 'Checks', exact: true }),
    ).toBeVisible();
  });
}

test('at 390 px a long word in the conversation does not scroll the page sideways', async () => {
  await page.setViewportSize(phone);
  await PullPage.open(reviewRequest);

  await expect(page.getByText('xxxxxxxxxx')).toBeVisible();
  expect(await PullPage.overflow()).toBeLessThanOrEqual(0);
  const links = page.getByRole('link', {
    name: /^(Comment|Review) on GitHub/u,
  });
  await expect(links).toHaveCount(5);
  for (const link of await links.all()) {
    await TapTargets.expectTallEnough(link);
  }
});

test('the linked ticket panel places a closing issue under its epic and initiative, and leaves an unplaced one as a link', async () => {
  await PullPage.open(reviewRequest);

  const panel = page.getByRole('region', { name: 'Linked ticket' });
  const placed = panel.locator('[data-ticket="acme-labs/api#101"]');
  await expect(
    placed.getByRole('link', { name: /Rate-limit sign-in attempts/u }),
  ).toHaveAttribute('href', 'https://github.com/acme-labs/api/issues/101');
  await expect(placed).toContainText('acme-labs/api #101');
  const epic = placed.locator('[data-kind="epic"]');
  await expect(
    epic.getByRole('link', { name: 'Sign-in with passkeys' }),
  ).toHaveAttribute('href', /\/issues\/10$/u);
  await expect(
    epic.getByRole('link', { name: 'Sign-in with passkeys' }),
  ).toHaveAttribute('target', '_blank');
  await expect(epic.locator('.visually-hidden')).toHaveText('(opens GitHub)');
  await expect(epic.locator('[data-count="done"]')).toBeVisible();
  const initiative = placed.locator('[data-kind="initiative"]');
  await expect(
    initiative.getByRole('link', { name: 'Public launch' }),
  ).toHaveAttribute('href', 'https://github.com/orgs/acme-labs/projects/1');

  const unplaced = panel.locator('[data-ticket="acme-labs/api#9001"]');
  await expect(unplaced).toContainText('Retire the export job');
  await expect(unplaced.locator('[data-kind]')).toHaveCount(0);
});

test('a pull request that closes nothing says there is no linked ticket', async () => {
  await PullPage.open(myPullRequest);

  await expect(
    page.getByRole('region', { name: 'Linked ticket' }),
  ).toContainText('No linked ticket.');
});

test('objectives that did not load leave the issue links without placements', async () => {
  await PullPage.objectives('failing');
  await PullPage.open(reviewRequest);

  const panel = page.getByRole('region', { name: 'Linked ticket' });
  await expect(
    panel.getByRole('link', { name: /Rate-limit sign-in attempts/u }),
  ).toBeVisible();
  await expect(panel.locator('[data-kind]')).toHaveCount(0);
});

test('at 390 px the linked ticket panel does not scroll sideways and its links are comfortable to tap', async () => {
  await page.setViewportSize(phone);
  await PullPage.open(reviewRequest);

  const panel = page.getByRole('region', { name: 'Linked ticket' });
  await expect(panel).toContainText('Sign-in with passkeys');
  expect(await PullPage.overflow()).toBeLessThanOrEqual(0);
  for (const link of await panel.getByRole('link').all()) {
    await TapTargets.expectTallEnough(link);
  }
});
