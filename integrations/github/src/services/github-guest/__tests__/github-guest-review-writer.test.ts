import {
  GuestTokenRejectedError,
  GuestTokenSsoRequiredError,
  GuestTokenUnavailableError,
  PullRequestNotFoundError,
  PullRequestRateLimitedError,
  PullRequestReviewForbiddenError,
  PullRequestReviewRefusedError,
  PullRequestReviewUnreadableError,
} from '@dash/integrations-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ZodError } from 'zod';

import { FakeGuestGithub } from '#src/__tests__/support/fake-guest-github.ts';
import { GithubGuestRouteRefusedError } from '#src/errors.ts';
import { GithubGuestReviewWriter } from '#src/services/github-guest/github-guest-review-writer.ts';
import {
  FakeGuestReviews,
  headSha,
  postedReview,
  reviewPath,
  submission,
} from '#src/services/github-guest/__tests__/support/fake-guest-reviews.ts';

const now = new Date('2026-12-03T10:00:00Z');

afterEach(() => {
  vi.useRealTimers();
});

describe('GithubGuestReviewWriter submit', () => {
  it('posts the review with the guest token, the event, the commit and the body', async () => {
    const { writer, github } = new FakeGuestReviews({
      reply: { body: postedReview },
    });

    await writer.submit({ ...submission, body: 'Looks good.' });

    expect(github.calls).toEqual([
      expect.objectContaining({
        method: 'POST',
        path: reviewPath,
        authorization: 'token ghp_ada_example',
      }),
    ]);
    expect(JSON.parse(github.calls[0]?.body ?? '')).toEqual({
      event: 'APPROVE',
      commit_id: headSha,
      body: 'Looks good.',
    });
  });

  it('leaves the body out when there is none, and resolves to the posted review', async () => {
    const { writer, github } = new FakeGuestReviews({
      reply: { body: postedReview },
    });

    await expect(writer.submit(submission)).resolves.toEqual({
      id: '90001',
      state: 'APPROVED',
      url: postedReview.html_url,
      submittedAt: '2026-12-03T09:30:00Z',
    });
    expect(JSON.parse(github.calls[0]?.body ?? '')).toEqual({
      event: 'APPROVE',
      commit_id: headSha,
    });
  });

  it('sends nothing for a request for changes with no body', async () => {
    const { writer, github } = new FakeGuestReviews({
      reply: { body: postedReview },
    });

    await expect(
      writer.submit({ ...submission, event: 'REQUEST_CHANGES' }),
    ).rejects.toBeInstanceOf(ZodError);
    expect(github.calls).toEqual([]);
  });

  it('rejects as unreadable after exactly one post when the answer cannot be read', async () => {
    const { submitted_at: _omitted, ...unreadable } = postedReview;
    const { writer, github } = new FakeGuestReviews({
      reply: { body: unreadable },
    });

    await expect(writer.submit(submission)).rejects.toBeInstanceOf(
      PullRequestReviewUnreadableError,
    );
    expect(github.calls).toHaveLength(1);
  });
});

describe('GithubGuestReviewWriter submit when GitHub forbids the review', () => {
  it.each([
    {
      name: 'a fine-grained token’s message',
      body: { message: 'Resource not accessible by personal access token' },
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
      name: 'accepted scopes naming repo that the token lacks',
      body: { message: 'Forbidden' },
      headers: {
        'x-accepted-oauth-scopes': 'repo, public_repo',
        'x-oauth-scopes': 'read:org',
      },
      missingPermission: true,
    },
    {
      name: 'accepted scopes naming repo that the token has',
      body: { message: 'Forbidden' },
      headers: {
        'x-accepted-oauth-scopes': 'repo, public_repo',
        'x-oauth-scopes': 'repo, read:org',
      },
      missingPermission: false,
    },
    {
      name: 'accepted scopes naming repo and no word of the token’s own',
      body: { message: 'Forbidden' },
      headers: { 'x-accepted-oauth-scopes': 'repo, public_repo' },
      missingPermission: false,
    },
    {
      name: 'no reason',
      body: { message: 'Forbidden' },
      headers: {},
      missingPermission: false,
    },
  ])('rejects a 403 with $name as forbidden', async (answer) => {
    const error = await FakeGuestReviews.failureOf(
      403,
      answer.body,
      answer.headers,
    );

    expect(error).toBeInstanceOf(PullRequestReviewForbiddenError);
    expect(error).toMatchObject({
      missingPermission: answer.missingPermission,
      repository: 'acme-widgets/storefront',
    });
  });
});

describe('GithubGuestReviewWriter submit when the organization requires single sign-on', () => {
  it('rejects a 403 with single sign-on as the token not being authorized', async () => {
    const error = await FakeGuestReviews.failureOf(
      403,
      { message: 'Resource protected by organization SAML enforcement.' },
      {
        'x-github-sso':
          'required; url=https://github.com/orgs/acme-widgets/sso?authorization_request=1',
      },
    );

    expect(error).toBeInstanceOf(GuestTokenSsoRequiredError);
    expect(error).toMatchObject({
      organization: 'acme-widgets',
      authorizeUrl:
        'https://github.com/orgs/acme-widgets/sso?authorization_request=1',
    });
  });
});

describe('GithubGuestReviewWriter submit when the organization hides the pull request behind single sign-on', () => {
  it('rejects a 404 with single sign-on as the token not being authorized, after one post', async () => {
    const error = await FakeGuestReviews.failureOf(
      404,
      { message: 'Not Found' },
      {
        'x-github-sso':
          'required; url=https://github.com/orgs/acme-widgets/sso?authorization_request=1',
      },
    );

    expect(error).toBeInstanceOf(GuestTokenSsoRequiredError);
    expect(error).not.toBeInstanceOf(PullRequestNotFoundError);
    expect(error).toMatchObject({
      organization: 'acme-widgets',
      authorizeUrl:
        'https://github.com/orgs/acme-widgets/sso?authorization_request=1',
    });
  });
});

describe('GithubGuestReviewWriter submit when the transport refuses the post', () => {
  it('rejects as the refusal, not as an unavailable token', async () => {
    const { transport } = new FakeGuestGithub();
    const refusal = new GithubGuestRouteRefusedError({});
    vi.spyOn(transport, 'postReview').mockRejectedValue(refusal);

    await expect(
      new GithubGuestReviewWriter({ transport }).submit(submission),
    ).rejects.toBe(refusal);
  });
});

describe('GithubGuestReviewWriter submit when GitHub refuses the token or the request', () => {
  it('rejects a 401 as a rejected guest token', async () => {
    expect(
      await FakeGuestReviews.failureOf(401, { message: 'Bad credentials' }),
    ).toBeInstanceOf(GuestTokenRejectedError);
  });

  it('rejects a 5xx as an unavailable guest token, without retrying', async () => {
    expect(
      await FakeGuestReviews.failureOf(502, { message: 'Bad Gateway' }),
    ).toBeInstanceOf(GuestTokenUnavailableError);
  });

  it('rejects a 429 as rate limited', async () => {
    expect(
      await FakeGuestReviews.failureOf(429, { message: 'Slow down' }),
    ).toBeInstanceOf(PullRequestRateLimitedError);
  });

  it('rejects a 403 with a spent budget as rate limited until it resets', async () => {
    vi.useFakeTimers({ now });

    const error = await FakeGuestReviews.failureOf(
      403,
      { message: 'Forbidden' },
      { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '1796292000' },
    );

    expect(error).toBeInstanceOf(PullRequestRateLimitedError);
    expect(error).toMatchObject({ resetAt: new Date(1_796_292_000_000) });
  });
});

describe('GithubGuestReviewWriter submit when GitHub will not take the review', () => {
  it('rejects a 404 as a missing pull request', async () => {
    expect(
      await FakeGuestReviews.failureOf(404, { message: 'Not Found' }),
    ).toBeInstanceOf(PullRequestNotFoundError);
  });

  it('rejects reviewing one’s own pull request with its reason', async () => {
    const error = await FakeGuestReviews.failureOf(422, {
      message: 'Unprocessable Entity',
      errors: ['Can not approve your own pull request'],
    });

    expect(error).toBeInstanceOf(PullRequestReviewRefusedError);
    expect(error).toMatchObject({
      reason: 'own-pull-request',
      repository: 'acme-widgets/storefront',
    });
  });

  it('rejects any other 422 as refused for another reason', async () => {
    const error = await FakeGuestReviews.failureOf(422, {
      message: 'Unprocessable Entity',
      errors: [{ message: 'commit_id is not part of the pull request' }],
    });

    expect(error).toBeInstanceOf(PullRequestReviewRefusedError);
    expect(error).toMatchObject({ reason: 'other' });
  });

  it('rejects a 422 saying the endpoint was spammed as rate limited', async () => {
    vi.useFakeTimers({ now });

    const error = await FakeGuestReviews.failureOf(422, {
      message: 'endpoint has been spammed',
    });

    expect(error).toBeInstanceOf(PullRequestRateLimitedError);
    expect(error).toMatchObject({
      resetAt: new Date(now.getTime() + 60_000),
    });
  });
});
