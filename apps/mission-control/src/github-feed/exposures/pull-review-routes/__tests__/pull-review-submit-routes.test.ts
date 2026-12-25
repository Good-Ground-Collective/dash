import {
  PullRequestRateLimitedError,
  PullRequestReviewForbiddenError,
  PullRequestReviewRefusedError,
  PullRequestReviewUnreadableError,
} from '@dash/integrations-core';
import { afterEach, describe, expect, it } from 'vitest';

import {
  adaId,
  graceId,
} from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import { postedReview } from '#src/github-feed/__tests__/support/pull-reviews/fake-review-writers.ts';
import { ServedGithubFeed } from '#src/github-feed/__tests__/support/served-github-feed.ts';
import {
  headSha,
  reviewKey,
  ReviewRequests,
} from '#src/github-feed/exposures/pull-review-routes/__tests__/support/review-requests.ts';
import { WorkspaceRouteRequests } from '#src/github-feed/exposures/github-feed-routes/__tests__/support/workspace-route-requests.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { pullReviewResultSchema } from '#src/github-feed/contracts/pull-reviews/pull-review-request.ts';

afterEach(async () => {
  await ServedGithubFeed.stopAll();
});

describe('POST /integrations/github/pulls/:id/reviews', () => {
  it('posts the review and answers with the review', async () => {
    const harness = await ReviewRequests.reviewer();

    const response = await ReviewRequests.post({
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
    const harness = await ReviewRequests.reviewer();

    const response = await ReviewRequests.post({ harness, userId: null });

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
    const harness = await ReviewRequests.reviewer();

    const response = await ReviewRequests.post({ harness, body });

    expect(response.statusCode).toBe(400);
    expect(harness.ownedReviews.submissions).toEqual([]);
  });

  it('answers a moved head with its status and code', async () => {
    const harness = await ReviewRequests.reviewer();

    const response = await ReviewRequests.post({
      harness,
      body: { commitId: 'b'.repeat(40) },
    });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ code: 'REVIEW_HEAD_MOVED' });
  });
});

describe('POST /integrations/github/pulls/:id/reviews GitHub failures', () => {
  it('answers 422 when GitHub refuses the review', async () => {
    const harness = await ReviewRequests.reviewer();
    harness.ownedReviews.failure = new PullRequestReviewRefusedError({
      repository: 'acme/app',
      reason: 'other',
      message: 'Unprocessable',
    });

    const response = await ReviewRequests.post({ harness });

    expect(response.statusCode).toBe(422);
    expect(response.json()).toMatchObject({ code: 'REVIEW_REFUSED' });
  });

  it('answers 403 when the installation may not write pull requests', async () => {
    const harness = await ReviewRequests.reviewer();
    harness.ownedReviews.failure = new PullRequestReviewForbiddenError({
      repository: 'acme/app',
      missingPermission: true,
    });

    const response = await ReviewRequests.post({ harness });

    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({ code: 'REVIEW_NOT_PERMITTED' });
  });

  it('answers 503 when GitHub’s outcome is unknown', async () => {
    const harness = await ReviewRequests.reviewer();
    harness.ownedReviews.failure = new PullRequestReviewUnreadableError({
      repository: 'acme/app',
    });

    const response = await ReviewRequests.post({ harness });

    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({ code: 'REVIEW_OUTCOME_UNKNOWN' });
  });
});

describe('POST /integrations/github/pulls/:id/reviews 429', () => {
  it('sets retry-after from GitHub’s reset when GitHub limits the App', async () => {
    const harness = await ReviewRequests.reviewer();
    harness.ownedReviews.failure = new PullRequestRateLimitedError({
      repository: 'acme/app',
      resetAt: new Date(Date.now() + 90_000),
    });

    const response = await ReviewRequests.post({ harness });

    expect(response.statusCode).toBe(429);
    expect(response.json()).toMatchObject({
      code: 'PULL_REQUEST_RATE_LIMITED',
    });
    expect(Number(response.headers['retry-after'])).toBeGreaterThan(80);
  });

  it('sets retry-after once the person posted too many reviews', async () => {
    const harness = await ReviewRequests.reviewer();
    for (let post = 0; post < 20; post += 1) {
      const posted = await ReviewRequests.post({
        harness,
        body: { idempotencyKey: crypto.randomUUID() },
      });
      expect(posted.statusCode).toBe(200);
    }

    const response = await ReviewRequests.post({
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
    const harness = await ReviewRequests.reviewer();
    await ReviewRequests.details(harness);
    await ReviewRequests.details(harness);
    expect(harness.pullDetails.queries).toHaveLength(1);

    await ReviewRequests.post({ harness });
    await ReviewRequests.details(harness);

    expect(harness.pullDetails.queries).toHaveLength(2);
  });

  it('tells the person who reviewed, and nobody else', async () => {
    const harness = await ReviewRequests.reviewer();
    harness.published.length = 0;

    await ReviewRequests.post({ harness });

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
    const harness = await ReviewRequests.reviewer();
    const first = await ReviewRequests.post({ harness });
    harness.published.length = 0;

    const replay = await ReviewRequests.post({ harness });

    expect(replay.statusCode).toBe(200);
    expect(replay.json()).toEqual(first.json());
    expect(harness.ownedReviews.submissions).toHaveLength(1);
    expect(harness.published).toEqual([]);
  });

  it('answers 422 for a key used for a different review', async () => {
    const harness = await ReviewRequests.reviewer();
    await ReviewRequests.post({ harness });

    const response = await ReviewRequests.post({
      harness,
      body: { event: 'COMMENT', body: 'Another review.' },
    });

    expect(response.statusCode).toBe(422);
    expect(response.json()).toMatchObject({ code: 'REVIEW_KEY_REUSED' });
  });
});

describe('PullReviewSubmitRoutes reviews by a member with no linked account', () => {
  class Unlinked {
    static async harness() {
      const harness = await WorkspaceRouteRequests.harness();
      harness.join({
        userId: graceId,
        workspaceId: foundingWorkspaceId,
        role: 'member',
      });
      return harness;
    }
  }

  it('refuses the submission before recording it or calling GitHub', async () => {
    const harness = await Unlinked.harness();

    const response = await WorkspaceRouteRequests.asMemberGrace(harness, {
      method: 'POST',
      url: '/integrations/github/pulls/PR_1/reviews',
      payload: {
        event: 'APPROVE',
        commitId: headSha,
        idempotencyKey: reviewKey,
      },
    });

    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({ code: 'GITHUB_LOGIN_NOT_LINKED' });
    expect(harness.reviewSubmissions.rows).toEqual([]);
    expect(harness.ownedReviews.submissions).toEqual([]);
  });

  it('says so in the review state', async () => {
    const harness = await Unlinked.harness();
    const blocked = {
      allowed: false,
      reason: {
        code: 'github-login-not-linked',
        message: 'No GitHub account linked.',
      },
    };

    const response = await WorkspaceRouteRequests.asMemberGrace(harness, {
      url: '/integrations/github/pulls/PR_1/review-state',
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      postsAs: null,
      actions: {
        approve: blocked,
        requestChanges: blocked,
        comment: blocked,
      },
    });
  });
});
