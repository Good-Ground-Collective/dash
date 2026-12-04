import {
  PullRequestRateLimitedError,
  PullRequestReviewForbiddenError,
  PullRequestReviewRefusedError,
  PullRequestReviewUnreadableError,
} from '@dash/integrations-core';
import { afterEach, describe, expect, it } from 'vitest';

import {
  adaId,
  GithubFeedFixtures,
  ownedId,
} from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import { GithubFeedHarness } from '#src/github-feed/__tests__/support/github-feed-harness.ts';
import { postedReview } from '#src/github-feed/__tests__/support/pull-reviews/fake-review-writers.ts';
import { ServedGithubFeed } from '#src/github-feed/__tests__/support/served-github-feed.ts';
import { pullReviewResultSchema } from '#src/github-feed/contracts/pull-reviews/pull-review-request.ts';

afterEach(async () => {
  await ServedGithubFeed.stopAll();
});

const headSha = 'a'.repeat(40);
const reviewKey = '30000000-0000-4000-8000-000000000001';

type ReviewField = 'event' | 'body' | 'commitId' | 'idempotencyKey';

class Reviewed {
  static async post(props: {
    harness: GithubFeedHarness;
    userId?: string | null;
    body?: Partial<Record<ReviewField, string | undefined>>;
  }) {
    const userId = props.userId === undefined ? adaId : props.userId;
    return (await props.harness.start()).inject({
      method: 'POST',
      url: '/integrations/github/pulls/PR_1/reviews',
      headers: userId === null ? {} : GithubFeedHarness.cookie(userId),
      payload: {
        event: 'APPROVE',
        commitId: headSha,
        idempotencyKey: reviewKey,
        ...props.body,
      },
    });
  }

  static async details(harness: GithubFeedHarness) {
    return (await harness.start()).inject({
      url: '/integrations/github/pulls/PR_1',
      headers: GithubFeedHarness.cookie(adaId),
    });
  }

  /** Ada, who reviews pull request 1 on a head commit a review can name. */
  static async reviewer(): Promise<GithubFeedHarness> {
    const harness = await new GithubFeedHarness({ guests: true }).link({
      userId: adaId,
      login: 'ada-example',
    });
    ServedGithubFeed.track(harness);
    harness.records.add(GithubFeedFixtures.target());
    harness.feed.activity = {
      ...GithubFeedFixtures.activity(),
      reviewRequests: [GithubFeedFixtures.pullRequest({ number: 1, headSha })],
    };
    await harness.module.reconcile.syncConnection({ connectionId: ownedId });
    return harness;
  }
}

describe('POST /integrations/github/pulls/:id/reviews', () => {
  it('posts the review and answers with the review', async () => {
    const harness = await Reviewed.reviewer();

    const response = await Reviewed.post({
      harness,
      body: { body: 'Looks good.' },
    });

    expect(response.statusCode).toBe(200);
    expect(pullReviewResultSchema.parse(response.json())).toEqual({
      submissionId: harness.reviewSubmissions.rows[0]?.id,
      event: 'APPROVE',
      state: 'APPROVED',
      url: postedReview.url,
      submittedAt: harness.reviewSubmissions.rows[0]?.finishedAt?.toISOString(),
      postedAs: 'ada-example',
    });
    expect(harness.ownedReviews.submissions).toMatchObject([
      { repository: 'acme/app', number: 1, commitSha: headSha },
    ]);
  });

  it('needs a signed-in person', async () => {
    const harness = await Reviewed.reviewer();

    const response = await Reviewed.post({ harness, userId: null });

    expect(response.statusCode).toBe(401);
    expect(response.json()).toMatchObject({ code: 'SIGN_IN_REQUIRED' });
  });

  it.each([
    ['a missing event', { event: undefined }],
    [
      'a blank body to request changes',
      { event: 'REQUEST_CHANGES', body: ' ' },
    ],
    ['no body to comment', { event: 'COMMENT' }],
    ['a short commit', { commitId: 'abc123' }],
    ['a key that is not a uuid', { idempotencyKey: 'again' }],
    ['a body over 65,536 characters', { body: 'x'.repeat(65_537) }],
  ])('answers 400 for %s', async (_name, body) => {
    const harness = await Reviewed.reviewer();

    const response = await Reviewed.post({ harness, body });

    expect(response.statusCode).toBe(400);
    expect(harness.ownedReviews.submissions).toEqual([]);
  });

  it('answers a moved head with its status and code', async () => {
    const harness = await Reviewed.reviewer();

    const response = await Reviewed.post({
      harness,
      body: { commitId: 'b'.repeat(40) },
    });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ code: 'REVIEW_HEAD_MOVED' });
  });
});

describe('POST /integrations/github/pulls/:id/reviews GitHub failures', () => {
  it('answers 422 when GitHub refuses the review', async () => {
    const harness = await Reviewed.reviewer();
    harness.ownedReviews.failure = new PullRequestReviewRefusedError({
      repository: 'acme/app',
      reason: 'other',
      message: 'Unprocessable',
    });

    const response = await Reviewed.post({ harness });

    expect(response.statusCode).toBe(422);
    expect(response.json()).toMatchObject({ code: 'REVIEW_REFUSED' });
  });

  it('answers 403 when the installation may not write pull requests', async () => {
    const harness = await Reviewed.reviewer();
    harness.ownedReviews.failure = new PullRequestReviewForbiddenError({
      repository: 'acme/app',
      missingPermission: true,
    });

    const response = await Reviewed.post({ harness });

    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({ code: 'REVIEW_NOT_PERMITTED' });
  });

  it('answers 503 when GitHub’s outcome is unknown', async () => {
    const harness = await Reviewed.reviewer();
    harness.ownedReviews.failure = new PullRequestReviewUnreadableError({
      repository: 'acme/app',
    });

    const response = await Reviewed.post({ harness });

    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({ code: 'REVIEW_OUTCOME_UNKNOWN' });
  });
});

describe('POST /integrations/github/pulls/:id/reviews 429', () => {
  it('sets retry-after from GitHub’s reset when GitHub limits the App', async () => {
    const harness = await Reviewed.reviewer();
    harness.ownedReviews.failure = new PullRequestRateLimitedError({
      repository: 'acme/app',
      resetAt: new Date(Date.now() + 90_000),
    });

    const response = await Reviewed.post({ harness });

    expect(response.statusCode).toBe(429);
    expect(response.json()).toMatchObject({
      code: 'PULL_REQUEST_RATE_LIMITED',
    });
    expect(Number(response.headers['retry-after'])).toBeGreaterThan(80);
  });

  it('sets retry-after once the person posted too many reviews', async () => {
    const harness = await Reviewed.reviewer();
    for (let post = 0; post < 20; post += 1) {
      const posted = await Reviewed.post({
        harness,
        body: { idempotencyKey: crypto.randomUUID() },
      });
      expect(posted.statusCode).toBe(200);
    }

    const response = await Reviewed.post({
      harness,
      body: { idempotencyKey: crypto.randomUUID() },
    });

    expect(response.statusCode).toBe(429);
    expect(response.json()).toMatchObject({ code: 'REVIEW_THROTTLED' });
    expect(Number(response.headers['retry-after'])).toBeGreaterThan(0);
  });
});

describe('POST /integrations/github/pulls/:id/reviews refreshing', () => {
  it('reads GitHub again for the pull request’s details afterwards', async () => {
    const harness = await Reviewed.reviewer();
    await Reviewed.details(harness);
    await Reviewed.details(harness);
    expect(harness.pullDetails.queries).toHaveLength(1);

    await Reviewed.post({ harness });
    await Reviewed.details(harness);

    expect(harness.pullDetails.queries).toHaveLength(2);
  });

  it('tells the person who reviewed, and nobody else', async () => {
    const harness = await Reviewed.reviewer();
    harness.published.length = 0;

    await Reviewed.post({ harness });

    expect(
      harness.published.filter(
        ({ type }) => type === 'github.pull-request.reviewed',
      ),
    ).toMatchObject([
      {
        audience: { kind: 'person', userId: adaId },
        data: { pullRequestId: 'PR_1', event: 'APPROVE' },
      },
    ]);
  });

  it('answers a replayed key with the same review and publishes nothing new', async () => {
    const harness = await Reviewed.reviewer();
    const first = await Reviewed.post({ harness });
    harness.published.length = 0;

    const replay = await Reviewed.post({ harness });

    expect(replay.statusCode).toBe(200);
    expect(replay.json()).toEqual(first.json());
    expect(harness.ownedReviews.submissions).toHaveLength(1);
    expect(harness.published).toEqual([]);
  });

  it('answers 422 for a key used for a different review', async () => {
    const harness = await Reviewed.reviewer();
    await Reviewed.post({ harness });

    const response = await Reviewed.post({
      harness,
      body: { event: 'COMMENT', body: 'Another review.' },
    });

    expect(response.statusCode).toBe(422);
    expect(response.json()).toMatchObject({ code: 'REVIEW_KEY_REUSED' });
  });
});
