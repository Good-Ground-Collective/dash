import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { phone, TapTargets } from './support/layout/tap-targets.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });
const postedSchema = z.object({
  reviews: z.array(
    z.object({
      id: z.string(),
      event: z.string(),
      body: z.string().optional(),
      commitId: z.string(),
      idempotencyKey: z.uuid(),
    }),
  ),
});

test.describe.configure({ mode: 'serial' });

let page: Page;
let missionControl = '';

const reviewRequest = 'acme-labs/api/pull/405';
const myPullRequest = 'acme-labs/web/pull/90';

/** The review bar and dialog of the pull request page. */
class ReviewPage {
  static async scenario(name: string): Promise<void> {
    await page.request.post(
      `${missionControl}/integrations/github/pulls/__stub/reviews`,
      {
        data: { scenario: name },
      },
    );
  }

  static async open(id: string): Promise<void> {
    await page.goto(`/github/pulls/${encodeURIComponent(id)}`);
    await expect(page.getByRole('group', { name: 'Review' })).toBeVisible();
  }

  static async posted() {
    const response = await page.request.get(
      `${missionControl}/integrations/github/pulls/__stub/reviews`,
    );
    return postedSchema.parse(await response.json()).reviews;
  }

  static bar() {
    return page.getByRole('group', { name: 'Review' });
  }

  static dialog() {
    return page.getByRole('dialog');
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
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.request.post(
    `${missionControl}/integrations/github/__stub/feed?name=populated`,
  );
  await page.request.post(
    `${missionControl}/integrations/github/__stub/pull-details?name=normal`,
  );
  await page.request.post(
    `${missionControl}/objectives/__stub/scenario?name=populated`,
  );
  await ReviewPage.scenario('allowed');
});

test('the bar sits between the header and the checks, and a disabled action says why in visible text', async () => {
  await ReviewPage.open(myPullRequest);

  const bar = ReviewPage.bar();
  await expect(bar.getByRole('button')).toHaveText([
    'Approve',
    'Request changes',
    'Comment',
  ]);
  const approve = bar.getByRole('button', { name: 'Approve' });
  await expect(approve).toBeDisabled();
  await expect(approve).toHaveAccessibleDescription(
    'You can’t approve or request changes on your own pull request.',
  );
  await expect(
    bar.getByText(
      'You can’t approve or request changes on your own pull request.',
    ),
  ).toHaveCount(2);
  await expect(bar.getByRole('button', { name: 'Comment' })).toBeEnabled();
  await expect(
    bar.getByRole('button', { name: 'Comment' }),
  ).not.toHaveAttribute('aria-describedby');

  const order = await page.evaluate(() => {
    const position = (selector: string) =>
      document.querySelector(selector)?.getBoundingClientRect().top ?? -1;
    return [
      position('header.intro'),
      position('[role="group"][aria-label="Review"]'),
      position('section[aria-labelledby*="checks"]'),
    ];
  });
  expect(order[0]).toBeLessThan(order[1] ?? 0);
});

test('the dialog names the action and the pull request, says who posts, and Cancel posts nothing', async () => {
  await ReviewPage.open(reviewRequest);

  await ReviewPage.bar().getByRole('button', { name: 'Approve' }).click();
  const dialog = ReviewPage.dialog();
  await expect(
    dialog.getByRole('heading', { name: 'Approve acme-labs/api #405?' }),
  ).toBeVisible();
  await expect(dialog).toContainText('Posts as @ada-example');
  await expect(dialog.getByLabel('Review comment (optional)')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Approve' })).toBeEnabled();

  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toHaveCount(0);
  expect(await ReviewPage.posted()).toHaveLength(0);
});

test('a blank body blocks Comment until something is typed', async () => {
  await ReviewPage.open(reviewRequest);

  await ReviewPage.bar().getByRole('button', { name: 'Comment' }).click();
  const dialog = ReviewPage.dialog();
  await expect(
    dialog.getByRole('heading', { name: 'Comment on acme-labs/api #405?' }),
  ).toBeVisible();
  const confirm = dialog.getByRole('button', { name: 'Comment', exact: true });
  await expect(
    dialog.getByLabel('Review comment', { exact: true }),
  ).toBeVisible();
  await expect(confirm).toBeDisabled();

  await dialog.getByLabel('Review comment').fill('   ');
  await expect(confirm).toBeDisabled();
  await dialog.getByLabel('Review comment').fill('Looks fine to me.');
  await expect(confirm).toBeEnabled();
});

test('an approve posts once for the head the page showed, then says so with a link to GitHub', async () => {
  await ReviewPage.open(reviewRequest);

  await ReviewPage.bar().getByRole('button', { name: 'Approve' }).click();
  await ReviewPage.dialog()
    .getByRole('button', { name: 'Approve', exact: true })
    .dblclick();

  const status = page.getByRole('status').filter({ hasText: 'posted' });
  await expect(status).toContainText('Your review posted.');
  await expect(
    status.getByRole('link', { name: /^Open on GitHub/u }),
  ).toHaveAttribute(
    'href',
    'https://github.com/acme-labs/api/pull/405#pullrequestreview-9001',
  );
  await expect(ReviewPage.dialog()).toHaveCount(0);

  const posted = await ReviewPage.posted();
  expect(posted).toHaveLength(1);
  expect(posted[0]).toMatchObject({
    id: reviewRequest,
    event: 'APPROVE',
    commitId: 'a1b2c3d',
  });
});

test('each opening of the dialog sends a fresh key', async () => {
  await ReviewPage.open(reviewRequest);

  for (const text of ['first note', 'second note']) {
    await ReviewPage.bar().getByRole('button', { name: 'Comment' }).click();
    await ReviewPage.dialog().getByLabel('Review comment').fill(text);
    await ReviewPage.dialog()
      .getByRole('button', { name: 'Comment', exact: true })
      .click();
    await expect(
      page.getByRole('status').filter({ hasText: 'posted' }),
    ).toBeVisible();
  }

  const posted = await ReviewPage.posted();
  expect(posted.map((review) => review.body)).toEqual([
    'first note',
    'second note',
  ]);
  expect(new Set(posted.map((review) => review.idempotencyKey)).size).toBe(2);
});

test('a refusal stays in the dialog with what was typed', async () => {
  await ReviewPage.open(reviewRequest);

  await ReviewPage.bar().getByRole('button', { name: 'Comment' }).click();
  const dialog = ReviewPage.dialog();
  await dialog.getByLabel('Review comment').fill('please throttle me');
  await dialog.getByRole('button', { name: 'Comment', exact: true }).click();

  await expect(dialog.getByRole('alert')).toContainText(
    'You have posted a lot of reviews just now.',
  );
  await expect(dialog.getByLabel('Review comment')).toHaveValue(
    'please throttle me',
  );
  await expect(
    dialog.getByRole('button', { name: 'Comment', exact: true }),
  ).toBeEnabled();
});

test('a head that moved says the pull request changed', async () => {
  await ReviewPage.open(reviewRequest);

  await ReviewPage.bar().getByRole('button', { name: 'Comment' }).click();
  const dialog = ReviewPage.dialog();
  await dialog.getByLabel('Review comment').fill('this is stale');
  await dialog.getByRole('button', { name: 'Comment', exact: true }).click();

  await expect(dialog.getByRole('alert')).toContainText(
    'This pull request has new commits Dash hasn’t loaded yet. Reload to review the latest.',
  );
  await expect(dialog.getByLabel('Review comment')).toHaveValue(
    'this is stale',
  );
});

test('an unknown outcome tells the person to check GitHub and offers no resubmit', async () => {
  await ReviewPage.open(reviewRequest);

  await ReviewPage.bar().getByRole('button', { name: 'Comment' }).click();
  const dialog = ReviewPage.dialog();
  await dialog.getByLabel('Review comment').fill('maybe unknown');
  await dialog.getByRole('button', { name: 'Comment', exact: true }).click();

  await expect(dialog.getByRole('alert')).toContainText(
    'Reload and check the reviews on the pull request',
  );
  await expect(
    dialog.getByRole('button', { name: 'Comment', exact: true }),
  ).toBeDisabled();
});

test('a guest token learns it cannot review on the first try, then the bar shows why', async () => {
  await ReviewPage.scenario('guest-unknown');
  await ReviewPage.open(reviewRequest);

  const approve = ReviewPage.bar().getByRole('button', { name: 'Approve' });
  await expect(approve).toBeEnabled();
  await approve.click();
  const dialog = ReviewPage.dialog();
  await dialog.getByRole('button', { name: 'Approve', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText(
    'lacks Pull requests: write',
  );

  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(approve).toBeDisabled();
  await expect(approve).toHaveAccessibleDescription(
    /Your guest token can’t review pull requests/u,
  );
  expect(await ReviewPage.posted()).toHaveLength(0);
});

test('an installation without the permission shows every action disabled with the reason', async () => {
  await ReviewPage.scenario('installation-missing');
  await ReviewPage.open(reviewRequest);

  for (const name of ['Approve', 'Request changes', 'Comment']) {
    const button = ReviewPage.bar().getByRole('button', { name });
    await expect(button).toBeDisabled();
    await expect(button).toHaveAccessibleDescription(
      /Ask an organisation owner/u,
    );
  }
});

test('review state that could not be read disables the actions with a visible reason', async () => {
  await ReviewPage.scenario('unavailable');
  await ReviewPage.open(reviewRequest);

  await expect(
    ReviewPage.bar().getByRole('button', { name: 'Approve' }),
  ).toBeDisabled();
  await expect(ReviewPage.bar()).toContainText(
    'Dash couldn’t check whether you can review this pull request.',
  );
});

test('at 390 px nothing scrolls sideways, controls are tall enough and the dialog spans the viewport', async () => {
  await page.setViewportSize(phone);
  await ReviewPage.open(myPullRequest);

  expect(await ReviewPage.overflow()).toBeLessThanOrEqual(0);
  for (const button of await ReviewPage.bar().getByRole('button').all()) {
    await TapTargets.expectTallEnough(button);
  }

  await ReviewPage.bar().getByRole('button', { name: 'Comment' }).click();
  const dialog = ReviewPage.dialog();
  const box = await dialog.boundingBox();
  expect(box?.width ?? 0).toBeGreaterThanOrEqual(phone.width - 32);
  expect(box?.width ?? 0).toBeLessThanOrEqual(phone.width);
  await TapTargets.expectTallEnough(dialog.getByLabel('Review comment'));
  await TapTargets.expectTallEnough(
    dialog.getByRole('button', { name: 'Cancel' }),
  );
  await TapTargets.expectTallEnough(
    dialog.getByRole('button', { name: 'Comment', exact: true }),
  );
  expect(await ReviewPage.overflow()).toBeLessThanOrEqual(0);
});
