import {
  GrantRevokedError,
  PullRequestNotFoundError,
  PullRequestRateLimitedError,
  PullRequestReviewForbiddenError,
  PullRequestReviewRefusedError,
  PullRequestReviewUnreadableError,
} from '@dash/integrations-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ZodError } from 'zod';

import {
  FakeGithubReviews,
  headSha,
  postedReview,
  reviewsPath,
  submission,
} from '#src/services/github-pull-review/__tests__/support/fake-github-reviews.ts';

const now = new Date('2026-12-03T10:00:00Z');

afterEach(() => {
  vi.useRealTimers();
});

describe('GithubPullReview submit', () => {
  it('posts the review with the person’s token, the event and the commit', async () => {
    const reviews = FakeGithubReviews.ok();

    await reviews.writer().submit({ ...submission, body: 'Looks good.' });

    expect(reviews.posts).toEqual([
      {
        method: 'POST',
        path: reviewsPath,
        authorization: 'Bearer ghu_ada_example',
        body: { event: 'APPROVE', commit_id: headSha, body: 'Looks good.' },
      },
    ]);
  });

  it('leaves the body out when there is none', async () => {
    const reviews = FakeGithubReviews.ok();

    await reviews.writer().submit(submission);

    expect(reviews.posts[0]?.body).toEqual({
      event: 'APPROVE',
      commit_id: headSha,
    });
  });

  it('resolves to the posted review', async () => {
    const reviews = new FakeGithubReviews({
      status: 200,
      body: { ...postedReview, state: 'CHANGES_REQUESTED' },
    });

    await expect(reviews.writer().submit(submission)).resolves.toEqual({
      id: '90001',
      state: 'CHANGES_REQUESTED',
      url: postedReview.html_url,
      submittedAt: '2026-12-03T09:30:00Z',
    });
  });

  it('never retries a failed post', async () => {
    const reviews = new FakeGithubReviews({
      status: 500,
      body: { message: 'Server Error' },
    });

    await expect(reviews.writer().submit(submission)).rejects.toMatchObject({
      status: 500,
    });
    expect(reviews.posts).toHaveLength(1);
  });
});

describe('GithubPullReview submit with a refused submission', () => {
  it.each([
    {
      name: 'a blank request for changes',
      event: 'REQUEST_CHANGES',
      body: ' ',
    },
    { name: 'a comment with no body', event: 'COMMENT', body: undefined },
    {
      name: 'a body over 65,536 characters',
      event: 'COMMENT',
      body: 'x'.repeat(65_537),
    },
  ] as const)('sends nothing for $name', async ({ event, body }) => {
    const reviews = FakeGithubReviews.ok();

    await expect(
      reviews.writer().submit({ ...submission, event, body }),
    ).rejects.toBeInstanceOf(ZodError);
    expect(reviews.posts).toEqual([]);
  });

  it('sends nothing for a commit that is not a 40 or 64 character hash', async () => {
    const reviews = FakeGithubReviews.ok();

    await expect(
      reviews.writer().submit({ ...submission, commitSha: 'abc123' }),
    ).rejects.toBeInstanceOf(ZodError);
    expect(reviews.posts).toEqual([]);
  });

  it('takes a 64 character commit hash', async () => {
    await expect(
      FakeGithubReviews.ok()
        .writer()
        .submit({ ...submission, commitSha: 'b'.repeat(64) }),
    ).resolves.toBeDefined();
  });
});

describe('GithubPullReview submit when GitHub refuses', () => {
  it('rejects a 401 as a revoked grant', async () => {
    expect(
      await FakeGithubReviews.failureOf(401, { message: 'Bad credentials' }),
    ).toBeInstanceOf(GrantRevokedError);
  });

  it('rejects a 404 as a missing pull request', async () => {
    expect(
      await FakeGithubReviews.failureOf(404, { message: 'Not Found' }),
    ).toBeInstanceOf(PullRequestNotFoundError);
  });

  it('rejects a 429 as rate limited', async () => {
    expect(
      await FakeGithubReviews.failureOf(429, { message: 'Slow down' }),
    ).toBeInstanceOf(PullRequestRateLimitedError);
  });

  it.each([
    {
      name: 'a spent primary budget',
      headers: {
        'x-ratelimit-remaining': '0',
        'x-ratelimit-reset': '1796292000',
      },
      resetAt: new Date(1_796_292_000_000),
    },
    {
      name: 'a retry-after',
      headers: { 'retry-after': '30' },
      resetAt: new Date('2026-12-03T10:00:30Z'),
    },
  ])(
    'rejects a 403 with $name as rate limited until it resets',
    async ({ headers, resetAt }) => {
      vi.useFakeTimers({ now });

      const error = await FakeGithubReviews.failureOf(
        403,
        { message: 'Forbidden' },
        headers,
      );

      expect(error).toBeInstanceOf(PullRequestRateLimitedError);
      expect(error).toMatchObject({ resetAt });
    },
  );
});

describe('GithubPullReview submit when GitHub forbids the review', () => {
  it.each([
    {
      name: 'the integration message',
      body: { message: 'Resource not accessible by integration' },
      headers: {},
      missingPermission: true,
    },
    {
      name: 'the accepted permissions header',
      body: { message: 'Forbidden' },
      headers: { 'x-accepted-github-permissions': 'pull_requests=write' },
      missingPermission: true,
    },
    {
      name: 'no reason',
      body: { message: 'Forbidden' },
      headers: {},
      missingPermission: false,
    },
  ])('rejects a 403 with $name as forbidden', async (answer) => {
    const error = await FakeGithubReviews.failureOf(
      403,
      answer.body,
      answer.headers,
    );

    expect(error).toBeInstanceOf(PullRequestReviewForbiddenError);
    expect(error).toMatchObject({
      missingPermission: answer.missingPermission,
      repository: 'acme-labs/api',
    });
  });
});

describe('GithubPullReview submit when GitHub will not take the review', () => {
  it('rejects reviewing one’s own pull request with its reason', async () => {
    const error = await FakeGithubReviews.failureOf(422, {
      message: 'Unprocessable Entity',
      errors: ['Can not approve your own pull request'],
    });

    expect(error).toBeInstanceOf(PullRequestReviewRefusedError);
    expect(error).toMatchObject({
      reason: 'own-pull-request',
      repository: 'acme-labs/api',
    });
  });

  it('rejects any other 422 with GitHub’s message cut to 200 characters', async () => {
    const error = await FakeGithubReviews.failureOf(422, {
      message: ` ${'z'.repeat(300)}`,
    });

    expect(error).toBeInstanceOf(PullRequestReviewRefusedError);
    expect(error).toMatchObject({ reason: 'other', message: 'z'.repeat(200) });
  });

  it('joins the message with the errors GitHub lists', async () => {
    const error = await FakeGithubReviews.failureOf(422, {
      message: 'Unprocessable Entity',
      errors: [{ message: 'commit_id is not part of the pull request' }],
    });

    expect(error).toMatchObject({
      reason: 'other',
      message:
        'Unprocessable Entity: commit_id is not part of the pull request',
    });
  });

  it.each([
    { message: 'endpoint has been spammed', headers: {}, seconds: 60 },
    {
      message: 'was submitted too quickly',
      headers: { 'retry-after': '120' },
      seconds: 120,
    },
  ])(
    'rejects a 422 saying "$message" as rate limited',
    async ({ message, headers, seconds }) => {
      vi.useFakeTimers({ now });

      const error = await FakeGithubReviews.failureOf(
        422,
        { message },
        headers,
      );

      expect(error).toBeInstanceOf(PullRequestRateLimitedError);
      expect(error).toMatchObject({
        resetAt: new Date(now.getTime() + seconds * 1000),
      });
    },
  );
});

describe('GithubPullReview submit when GitHub posts a review it cannot read', () => {
  it('rejects as unreadable after exactly one post', async () => {
    const { submitted_at: _omitted, ...unreadable } = postedReview;
    const reviews = new FakeGithubReviews({ status: 200, body: unreadable });

    const error = await reviews
      .writer()
      .submit(submission)
      .catch((thrown: Error) => thrown);

    expect(error).toBeInstanceOf(PullRequestReviewUnreadableError);
    expect(error).toMatchObject({ repository: 'acme-labs/api' });
    expect(reviews.posts).toHaveLength(1);
  });

  it('rejects a 200 answering a pending review, and posts once', async () => {
    const reviews = new FakeGithubReviews({
      status: 200,
      body: { ...postedReview, state: 'PENDING' },
    });

    const error = await reviews
      .writer()
      .submit(submission)
      .catch((thrown: Error) => thrown);

    expect(error).toBeInstanceOf(PullRequestReviewUnreadableError);
    expect(reviews.posts).toHaveLength(1);
  });
});
