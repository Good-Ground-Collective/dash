import { expect, type Page, test } from '@playwright/test';
import { GithubFeedItems } from './support/github/github-feed-items.ts';
import { GithubFeedLongNameRequest } from './support/github/review-queue/github-feed-long-name-request.ts';
import { phone, TapTargets } from './support/layout/tap-targets.ts';
import { DataReads } from './support/review/data-reads.ts';
import { ReviewPage } from './support/review/review-page.ts';

test.describe.configure({ mode: 'serial' });

let page: Page;
let review: ReviewPage;

const reviewRequest = 'acme-labs/api/pull/405';
const myPullRequest = 'acme-labs/web/pull/90';

test.beforeAll(async ({ browser, baseURL }, testInfo) => {
  review = await ReviewPage.start({ browser, baseURL, testInfo });
  page = review.page;
});

test.beforeEach(async () => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await review.reset();
});

test('the bar sits between the header and the checks, and a disabled action says why in visible text', async () => {
  await review.open(myPullRequest);

  const bar = review.bar();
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
  await review.open(reviewRequest);

  await review.bar().getByRole('button', { name: 'Approve' }).click();
  const dialog = review.dialog();
  await expect(
    dialog.getByRole('heading', { name: 'Approve acme-labs/api #405?' }),
  ).toBeVisible();
  await expect(dialog).toContainText(
    'Posts as @ada-example. GitHub shows it as yours, with no Dash badge.',
  );
  await expect(dialog.getByLabel('Review comment (optional)')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Approve' })).toBeEnabled();

  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toHaveCount(0);
  expect(await review.posted()).toHaveLength(0);
});

test('a blank body blocks Comment until something is typed', async () => {
  await review.open(reviewRequest);

  await review.bar().getByRole('button', { name: 'Comment' }).click();
  const dialog = review.dialog();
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
  await review.open(reviewRequest);

  await review.bar().getByRole('button', { name: 'Approve' }).click();
  await review
    .dialog()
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
  await expect(review.dialog()).toHaveCount(0);

  const posted = await review.posted();
  expect(posted).toHaveLength(1);
  expect(posted[0]).toMatchObject({
    id: reviewRequest,
    event: 'APPROVE',
    commitId: GithubFeedItems.PULL_HEAD_SHA,
  });
});

test('each opening of the dialog sends a fresh key', async () => {
  await review.open(reviewRequest);

  for (const text of ['first note', 'second note']) {
    await review.bar().getByRole('button', { name: 'Comment' }).click();
    await review.dialog().getByLabel('Review comment').fill(text);
    await review
      .dialog()
      .getByRole('button', { name: 'Comment', exact: true })
      .click();
    await expect(
      page.getByRole('status').filter({ hasText: 'posted' }),
    ).toBeVisible();
  }

  const posted = await review.posted();
  expect(posted.map((review) => review.body)).toEqual([
    'first note',
    'second note',
  ]);
  expect(new Set(posted.map((review) => review.idempotencyKey)).size).toBe(2);
});

test('a refusal stays in the dialog with what was typed', async () => {
  await review.open(reviewRequest);

  await review.bar().getByRole('button', { name: 'Comment' }).click();
  const dialog = review.dialog();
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

test('a head that moved says the pull request changed and reloads the page data', async () => {
  await review.open(reviewRequest);
  const reads = new DataReads({ page });

  await review.bar().getByRole('button', { name: 'Comment' }).click();
  const dialog = review.dialog();
  await dialog.getByLabel('Review comment').fill('this is stale');
  await dialog.getByRole('button', { name: 'Comment', exact: true }).click();

  await expect(dialog.getByRole('alert')).toContainText(
    'This pull request has new commits Dash hasn’t loaded yet. Reload to review the latest.',
  );
  await expect(dialog.getByLabel('Review comment')).toHaveValue(
    'this is stale',
  );
  await expect.poll(() => reads.count()).toBeGreaterThan(0);
  reads.stop();
});

test('an unknown outcome tells the person to check GitHub and offers no resubmit', async () => {
  await review.open(reviewRequest);

  await review.bar().getByRole('button', { name: 'Comment' }).click();
  const dialog = review.dialog();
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
  await review.scenario('guest-unknown');
  await review.open(reviewRequest);

  const approve = review.bar().getByRole('button', { name: 'Approve' });
  await expect(approve).toBeEnabled();
  await approve.click();
  const dialog = review.dialog();
  await dialog.getByRole('button', { name: 'Approve', exact: true }).click();
  await expect(dialog.getByRole('alert')).toHaveText(
    'Your guest token for acme can’t post reviews. Check it has the repo scope and is authorized for acme single sign-on, then remove it in Settings and add it again.',
  );

  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(approve).toBeDisabled();
  await expect(approve).toHaveAccessibleDescription(
    'Your guest token for acme can’t post reviews. Check it has the repo scope and is authorized for acme single sign-on, then remove it in Settings and add it again.',
  );
  expect(await review.posted()).toHaveLength(0);
});

test('an installation without the permission shows every action disabled with the reason', async () => {
  await review.scenario('installation-missing');
  await review.open(reviewRequest);

  for (const name of ['Approve', 'Request changes', 'Comment']) {
    const button = review.bar().getByRole('button', { name });
    await expect(button).toBeDisabled();
    await expect(button).toHaveAccessibleDescription(
      /Ask an organisation owner/u,
    );
  }
});

test('a person with no linked GitHub account has every action disabled with the reason', async () => {
  await review.scenario('login-not-linked');
  await review.open(reviewRequest);

  for (const name of ['Approve', 'Request changes', 'Comment']) {
    const button = review.bar().getByRole('button', { name });
    await expect(button).toBeDisabled();
    await expect(button).toHaveAccessibleDescription(
      'No GitHub account linked.',
    );
  }
});

test('review state that could not be read disables the actions with a visible reason', async () => {
  await review.scenario('unavailable');
  await review.open(reviewRequest);

  await expect(
    review.bar().getByRole('button', { name: 'Approve' }),
  ).toBeDisabled();
  await expect(review.bar()).toContainText(
    'Dash couldn’t check whether you can review this pull request.',
  );
});

test('at 390 px nothing scrolls sideways, controls are tall enough and the dialog spans the viewport', async () => {
  await page.setViewportSize(phone);
  await review.open(myPullRequest);

  expect(await review.overflow()).toBeLessThanOrEqual(0);
  for (const button of await review.bar().getByRole('button').all()) {
    await TapTargets.expectTallEnough(button);
  }

  await review.bar().getByRole('button', { name: 'Comment' }).click();
  const dialog = review.dialog();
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
  expect(await review.overflow()).toBeLessThanOrEqual(0);
});

test('at 390 px a long unbroken repository name stays inside the dialog', async () => {
  await review.reset('long-repo-name');
  await page.setViewportSize(phone);
  await review.open(
    `${GithubFeedLongNameRequest.REPOSITORY}/pull/${String(GithubFeedLongNameRequest.NUMBER)}`,
  );

  await review.bar().getByRole('button', { name: 'Approve' }).click();
  const dialog = review.dialog();
  await expect(dialog.getByRole('heading')).toContainText(
    GithubFeedLongNameRequest.REPOSITORY,
  );
  const fits = await dialog.evaluate(
    (element) => element.scrollWidth <= element.clientWidth,
  );
  expect(fits).toBe(true);
  for (const name of ['Cancel', 'Approve']) {
    const box = await dialog
      .getByRole('button', { name, exact: true })
      .boundingBox();
    expect(box?.x ?? -1).toBeGreaterThanOrEqual(0);
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(phone.width);
  }
  expect(await review.overflow()).toBeLessThanOrEqual(0);
});
