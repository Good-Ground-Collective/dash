import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { GithubFeedItems } from './support/github/github-feed-items.ts';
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

const submissionSchema = z.object({
  event: z.string(),
  idempotencyKey: z.string(),
});
const movedHead = 'b2c3d4e5f60718293a4b5c6d7e8f9012345678a1';
const reviewsRoute = '**/integrations/github/pulls/*/reviews';

test('a posted review does not follow the person to another pull request', async () => {
  await review.open(reviewRequest);
  await review.bar().getByRole('button', { name: 'Comment' }).click();
  await review.dialog().getByLabel('Review comment').fill('first note');
  await review.confirm('Comment').click();
  await expect(review.posts()).toBeVisible();

  await review.openInApp(myPullRequest);

  await expect(page.getByText('Your review posted.')).toHaveCount(0);
  await expect(page.locator('a[href*="pull/405"]')).toHaveCount(0);
});

test('a draft does not follow the person to another pull request', async () => {
  await review.open(reviewRequest);
  await review.bar().getByRole('button', { name: 'Comment' }).click();
  await review.dialog().getByLabel('Review comment').fill('for the api');

  await review.openInApp(myPullRequest);

  await expect(review.dialog()).toHaveCount(0);
  await review.bar().getByRole('button', { name: 'Comment' }).click();
  await expect(
    review.dialog().getByRole('heading', {
      name: 'Comment on acme-labs/web #90?',
    }),
  ).toBeVisible();
  await expect(review.dialog().getByLabel('Review comment')).toHaveValue('');
});

test('a dialog that is posting cannot be dismissed, and the refusal lands in it', async () => {
  await review.scenario('guest-unknown');
  await review.open(reviewRequest);
  let release = (): void => undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(reviewsRoute, async (route) => {
    await gate;
    await route.continue();
  });

  await review.bar().getByRole('button', { name: 'Approve' }).click();
  const dialog = review.dialog();
  await review.confirm('Approve').click();
  const cancel = dialog.getByRole('button', { name: 'Cancel' });
  await expect(cancel).toBeDisabled();
  await page.keyboard.press('Escape');
  await page.mouse.click(4, 4);
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 100)));
  await expect(dialog).toBeVisible();

  release();
  await expect(dialog.getByRole('alert')).toHaveText(
    'Your guest token for acme can’t post reviews. Check it has the repo scope and is authorized for acme single sign-on, then remove it in Settings and add it again.',
  );
  await page.unroute(reviewsRoute);
  await expect(cancel).toBeEnabled();
  await cancel.click();
  await expect(
    review.bar().getByRole('button', { name: 'Approve' }),
  ).toBeDisabled();
});

test('a refusal keeps the draft through Cancel, a retry takes a fresh key, and a posted review clears it', async () => {
  await review.open(reviewRequest);
  const reads = new DataReads({ page });
  await review.bar().getByRole('button', { name: 'Comment' }).click();
  const dialog = review.dialog();
  await dialog.getByLabel('Review comment').fill('please throttle me');
  await review.confirm('Comment').click();
  await expect(dialog.getByRole('alert')).toBeVisible();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toHaveCount(0);

  await review.bar().getByRole('button', { name: 'Comment' }).click();
  await expect(dialog.getByLabel('Review comment')).toHaveValue(
    'please throttle me',
  );
  await page.waitForLoadState('networkidle');
  const before = reads.count();
  await dialog.getByLabel('Review comment').fill('now it is fine');
  await review.confirm('Comment').click();
  await expect(review.posts()).toBeVisible();
  await page.waitForLoadState('networkidle');
  expect(reads.count() - before).toBe(1);
  reads.stop();

  const attempts = await review.attempts();
  expect(attempts.map((attempt) => attempt.status)).toEqual([429, 200]);
  expect(attempts[1]?.idempotencyKey).not.toBe(attempts[0]?.idempotencyKey);

  await review.bar().getByRole('button', { name: 'Comment' }).click();
  await expect(dialog.getByLabel('Review comment')).toHaveValue('');
});

test('a refusal then a successful retry in the same dialog reloads the page data once', async () => {
  await review.open(reviewRequest);
  const reads = new DataReads({ page });
  await review.bar().getByRole('button', { name: 'Comment' }).click();
  const dialog = review.dialog();
  await dialog.getByLabel('Review comment').fill('please throttle me');
  await review.confirm('Comment').click();
  await expect(dialog.getByRole('alert')).toBeVisible();
  await page.waitForLoadState('networkidle');
  const before = reads.count();

  await dialog.getByLabel('Review comment').fill('now it is fine');
  await review.confirm('Comment').click();
  await expect(review.posts()).toBeVisible();
  await page.waitForLoadState('networkidle');
  reads.stop();

  expect(reads.count() - before).toBe(1);
});

test('a lost answer keeps the key, so sending again cannot post twice', async () => {
  await review.open(reviewRequest);
  let lost = true;
  await page.route(reviewsRoute, async (route) => {
    if (!lost) {
      await route.continue();
      return;
    }
    lost = false;
    await route.fetch();
    await route.abort('connectionreset');
  });

  await review.bar().getByRole('button', { name: 'Comment' }).click();
  const dialog = review.dialog();
  await dialog.getByLabel('Review comment').fill('did this land?');
  await review.confirm('Comment').click();
  await expect(dialog.getByRole('alert')).toContainText(
    'may or may not have posted',
  );
  await expect(dialog.getByLabel('Review comment')).toHaveAttribute(
    'readonly',
    '',
  );
  await review.confirm('Comment').click();
  await expect(review.posts()).toBeVisible();
  await page.unroute(reviewsRoute);

  const attempts = await review.attempts();
  expect(attempts).toHaveLength(2);
  expect(attempts[1]).toMatchObject({
    idempotencyKey: attempts[0]?.idempotencyKey,
    commitId: attempts[0]?.commitId,
    body: 'did this land?',
  });
  expect(await review.posted()).toHaveLength(1);
});

test('an unknown outcome after a pending answer lets the person start a fresh review on reopening', async () => {
  await review.open(reviewRequest);
  const sent: z.infer<typeof submissionSchema>[] = [];
  const refusals = [
    { status: 409, code: 'REVIEW_IN_PROGRESS' },
    { status: 503, code: 'REVIEW_OUTCOME_UNKNOWN' },
  ];
  await page.route(reviewsRoute, async (route) => {
    sent.push(submissionSchema.parse(route.request().postDataJSON()));
    const refusal = refusals.shift();
    if (refusal === undefined) {
      await route.continue();
      return;
    }
    await route.fulfill({
      status: refusal.status,
      json: {
        code: refusal.code,
        message: `Mission Control said ${refusal.code}.`,
      },
    });
  });

  await review.bar().getByRole('button', { name: 'Comment' }).click();
  const dialog = review.dialog();
  await dialog.getByLabel('Review comment').fill('first words');
  await review.confirm('Comment').click();
  await expect(dialog.getByRole('alert')).toContainText('REVIEW_IN_PROGRESS');
  await review.confirm('Comment').click();
  await expect(dialog.getByRole('alert')).toContainText(
    'REVIEW_OUTCOME_UNKNOWN',
  );
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toHaveCount(0);

  await review.bar().getByRole('button', { name: 'Approve' }).click();
  await expect(dialog.getByLabel('Review comment')).toHaveValue('');
  await expect(dialog.getByLabel('Review comment')).not.toHaveAttribute(
    'readonly',
    '',
  );
  await review.confirm('Approve').click();
  await expect(review.dialog()).toHaveCount(0);
  await page.unroute(reviewsRoute);

  expect(sent[1]?.idempotencyKey).toBe(sent[0]?.idempotencyKey);
  expect(sent[2]).toMatchObject({ event: 'APPROVE' });
  expect(sent[2]?.idempotencyKey).not.toBe(sent[0]?.idempotencyKey);
});

test('a signed-out post sends the person to sign in and back to the pull request', async () => {
  await review.open(reviewRequest);
  await review.bar().getByRole('button', { name: 'Comment' }).click();
  await review.dialog().getByLabel('Review comment').fill('too late');
  await page.request.post(`${review.missionControl}/api/auth/__stub/reset`);

  await review.confirm('Comment').click();

  await expect(page).toHaveURL(/\/sign-in\?returnTo=/u);
  expect(new URL(page.url()).searchParams.get('returnTo')).toBe(
    `/github/pulls/${encodeURIComponent(reviewRequest)}`,
  );
  await page.request.post(`${review.missionControl}/api/auth/__stub/sign-in`);
});

test('a head that moves while the dialog is open is never reviewed unseen', async () => {
  await review.open(reviewRequest);
  await review.bar().getByRole('button', { name: 'Comment' }).click();
  const dialog = review.dialog();
  await dialog.getByLabel('Review comment').fill('looks good');
  await review.moveHead(movedHead);

  await review.confirm('Comment').click();
  await expect(dialog.getByRole('alert')).toContainText(
    'This pull request changed while this was open.',
  );
  await expect(review.confirm('Comment')).toBeDisabled();
  await expect(dialog.getByLabel('Review comment')).toHaveValue('looks good');
  expect(await review.attempts()).toMatchObject([
    { commitId: GithubFeedItems.PULL_HEAD_SHA, status: 409 },
  ]);

  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await review.bar().getByRole('button', { name: 'Comment' }).click();
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  await review.confirm('Comment').click();
  await expect(review.posts()).toBeVisible();
  expect(await review.posted()).toMatchObject([
    { commitId: movedHead, body: 'looks good' },
  ]);
});

test('the text is sent as typed, and a blank approval is sent without one', async () => {
  await review.open(reviewRequest);
  const indented = '    indented code\nsecond line';
  await review.bar().getByRole('button', { name: 'Comment' }).click();
  await review.dialog().getByLabel('Review comment').fill(indented);
  await review.confirm('Comment').click();
  await expect(review.posts()).toBeVisible();

  await review.bar().getByRole('button', { name: 'Approve' }).click();
  await review.dialog().getByLabel('Review comment').fill('   ');
  await review.confirm('Approve').click();
  await expect(review.dialog()).toHaveCount(0);

  await expect.poll(async () => (await review.posted()).length).toBe(2);
  const posted = await review.posted();
  expect(posted[0]?.body).toBe(indented);
  expect(posted[1]).not.toHaveProperty('body');
});

test('a review address that is not https GitHub still says the review posted, without a link', async () => {
  await review.open(reviewRequest);
  await review.bar().getByRole('button', { name: 'Comment' }).click();
  await review.dialog().getByLabel('Review comment').fill('unsafe-link');
  await review.confirm('Comment').click();

  await expect(review.posts()).toContainText('Your review posted.');
  await expect(review.posts().getByRole('link')).toHaveCount(0);
});
