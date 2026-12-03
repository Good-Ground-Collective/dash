import {
  GuestTokenRejectedError,
  GuestTokenUnavailableError,
  PullRequestForbiddenError,
  PullRequestNotFoundError,
  pullRequestDetailsSchema,
  TrackerRateLimitedError,
} from '@dash/integrations-core';
import { describe, expect, it } from 'vitest';

import {
  commentsPath,
  GuestPullDetailsFixture,
  guestFailures,
  guestToken,
  requestedPath,
  reviewsPath,
} from '#src/services/github-guest/__tests__/support/guest-pull-details-fixture.ts';

const { review, person, comment } = GuestPullDetailsFixture;
const avatar = 'https://avatars.githubusercontent.com/';
const approvedAt = '2026-12-01T11:00:00Z';

describe('GithubGuestPullDetails comments', () => {
  it('maps a comment, with a deleted account as ghost and a null body as empty', async () => {
    const deleted = comment(2, { user: null, body: null });
    const fixture = new GuestPullDetailsFixture().answer({
      path: commentsPath,
      reply: { body: [comment(1), deleted] },
    });

    const result = pullRequestDetailsSchema.parse(await fixture.read());

    expect(result.comments).toEqual([
      {
        author: { login: 'grace-example', avatarUrl: `${avatar}grace-example` },
        body: 'comment 1',
        createdAt: '2026-12-01T10:00:00Z',
        url: 'https://github.com/acme-widgets/storefront/pull/7#issuecomment-1',
      },
      {
        author: { login: 'ghost', avatarUrl: null },
        body: '',
        createdAt: '2026-12-01T10:00:00Z',
        url: 'https://github.com/acme-widgets/storefront/pull/7#issuecomment-2',
      },
    ]);
    expect(result.truncated).toBe(false);
  });
});

describe('GithubGuestPullDetails reviews', () => {
  it('maps a submitted review and leaves out a pending one', async () => {
    const fixture = new GuestPullDetailsFixture().answer({
      path: reviewsPath,
      reply: {
        body: [
          review({ user: 'ada-example', state: 'APPROVED', at: approvedAt }),
          review({ user: 'sam-example', state: 'PENDING', at: null }),
        ],
      },
    });

    const { reviews } = pullRequestDetailsSchema.parse(await fixture.read());

    expect(reviews).toEqual([
      {
        author: { login: 'ada-example', avatarUrl: `${avatar}ada-example` },
        state: 'APPROVED',
        body: 'Looks fine',
        submittedAt: approvedAt,
        commitSha: 'c0ffee2',
        url: 'https://github.com/acme-widgets/storefront/pull/7#review',
      },
    ]);
  });

  it('keeps each person’s latest review that took a stand, ignoring comment-only reviews', async () => {
    const fixture = new GuestPullDetailsFixture().answer({
      path: reviewsPath,
      reply: {
        body: [
          review({
            user: 'Ada',
            state: 'CHANGES_REQUESTED',
            at: '2026-12-01T09:00:00Z',
          }),
          review({
            user: 'ada',
            state: 'APPROVED',
            at: '2026-12-01T10:00:00Z',
          }),
          review({ user: 'ada', state: 'COMMENTED', at: approvedAt }),
          review({
            user: null,
            state: 'DISMISSED',
            at: '2026-12-01T12:00:00Z',
          }),
          review({ user: 'octo-bot', state: 'COMMENTED', at: approvedAt }),
        ],
      },
    });

    const { reviewers } = await fixture.read();

    expect(reviewers).toEqual([
      { login: 'ada', state: 'APPROVED', submittedAt: '2026-12-01T10:00:00Z' },
      {
        login: 'ghost',
        state: 'DISMISSED',
        submittedAt: '2026-12-01T12:00:00Z',
      },
    ]);
  });
});

describe('GithubGuestPullDetails requested reviewers', () => {
  it('maps users and teams', async () => {
    const fixture = new GuestPullDetailsFixture().answer({
      path: requestedPath,
      reply: {
        body: {
          users: [person('sam-example')],
          teams: [{ slug: 'storefront-reviewers' }],
        },
      },
    });

    const { requestedReviewers } = await fixture.read();

    expect(requestedReviewers).toEqual([
      { kind: 'user', name: 'sam-example' },
      { kind: 'team', name: 'storefront-reviewers' },
    ]);
  });

  it('sets truncated when they run past one page', async () => {
    const link =
      '<https://api.github.com/repositories/1/pulls/7/requested_reviewers?per_page=100&page=2>; rel="last"';
    const fixture = new GuestPullDetailsFixture().answer({
      path: requestedPath,
      reply: {
        body: { users: [person('sam-example')], teams: [] },
        headers: { link },
      },
    });

    await expect(fixture.read()).resolves.toMatchObject({ truncated: true });
  });
});

describe('GithubGuestPullDetails paging comments', () => {
  it('keeps the newest 50 of a single page and says more existed', async () => {
    const fixture = new GuestPullDetailsFixture().pagedComments(80);

    const { comments, truncated } = await fixture.read();

    expect(comments).toHaveLength(50);
    expect(comments[0]?.body).toBe('comment 31');
    expect(comments.at(-1)?.body).toBe('comment 80');
    expect(truncated).toBe(true);
    expect(fixture.pagesRead(commentsPath)).toEqual(['1']);
  });

  it('reads the last page, and the page before it when it holds fewer than 50', async () => {
    const fixture = new GuestPullDetailsFixture().pagedComments(201);

    const { comments, truncated } = await fixture.read();

    expect(comments).toHaveLength(50);
    expect(comments[0]?.body).toBe('comment 152');
    expect(comments.at(-1)?.body).toBe('comment 201');
    expect(truncated).toBe(true);
    expect(fixture.pagesRead(commentsPath)).toEqual(['1', '3', '2']);
  });

  it('uses the first page as the page before a second last page', async () => {
    const fixture = new GuestPullDetailsFixture().pagedComments(101);

    const { comments } = await fixture.read();

    expect(comments[0]?.body).toBe('comment 52');
    expect(fixture.pagesRead(commentsPath)).toEqual(['1', '2']);
  });

  it('reads no further than the last page when it holds 50', async () => {
    const fixture = new GuestPullDetailsFixture().pagedComments(250);

    const { comments } = await fixture.read();

    expect(comments[0]?.body).toBe('comment 201');
    expect(fixture.pagesRead(commentsPath)).toEqual(['1', '3']);
  });
});

describe('GithubGuestPullDetails paging reviews', () => {
  it('keeps the newest 50 reviews and sets truncated when more existed', async () => {
    const reviews = Array.from({ length: 60 }, (_, index) =>
      review({
        user: `reviewer-${String(index)}`,
        state: 'COMMENTED',
        at: approvedAt,
        body: `review ${String(index)}`,
      }),
    );
    const fixture = new GuestPullDetailsFixture().answer({
      path: reviewsPath,
      reply: { body: reviews },
    });

    const result = await fixture.read();

    expect(result.reviews).toHaveLength(50);
    expect(result.reviews[0]?.body).toBe('review 10');
    expect(result.truncated).toBe(true);
  });
});

describe('GithubGuestPullDetails reviewers across pages', () => {
  it('finds a reviewer whose only stand is on the first of three pages', async () => {
    const early = { user: 'ada-example', at: '2026-12-01T08:00:00Z' };
    const fixture = new GuestPullDetailsFixture().pagedReviews([
      review({ ...early, state: 'APPROVED' }),
      ...GuestPullDetailsFixture.commentReviews(248),
      review({ ...early, at: approvedAt, state: 'COMMENTED' }),
    ]);

    const result = await fixture.read();

    expect(result.reviewers).toEqual([
      { login: early.user, state: 'APPROVED', submittedAt: early.at },
    ]);
    expect(result.reviews).toHaveLength(50);
    expect(result.truncated).toBe(true);
    expect(fixture.pagesRead(reviewsPath).sort()).toEqual(['1', '2', '3']);
    expect(fixture.github.calls.every(({ method }) => method === 'GET')).toBe(
      true,
    );
  });
});

describe('GithubGuestPullDetails conditional reads', () => {
  it('answers 304 from what it remembered, paging included, and asks GraphQL again', async () => {
    const fixture = new GuestPullDetailsFixture()
      .pagedComments(150, '"c"')
      .answer({
        path: reviewsPath,
        reply: {
          body: [
            review({ user: 'ada-example', state: 'APPROVED', at: approvedAt }),
          ],
          headers: { etag: '"r"' },
        },
      });

    const first = await fixture.read();
    const second = await fixture.read();

    expect(second).toEqual(first);
    expect(second.comments).toHaveLength(50);
    const conditional = fixture.github.calls.filter(
      ({ ifNoneMatch }) => ifNoneMatch !== null,
    );
    expect(conditional.map(({ path }) => path).sort()).toEqual(
      [commentsPath, commentsPath, reviewsPath].sort(),
    );
    expect(fixture.graphql.callsTo('DashGuestClosingIssues')).toHaveLength(2);
  });
});

describe('GithubGuestPullDetails requests', () => {
  it('makes every REST call a GET with the guest token', async () => {
    const fixture = new GuestPullDetailsFixture().pagedComments(201);

    await fixture.read();

    expect(fixture.github.calls.length).toBeGreaterThan(3);
    expect(fixture.github.calls.every(({ method }) => method === 'GET')).toBe(
      true,
    );
    expect(
      fixture.github.calls.every(
        ({ authorization }) => authorization === `token ${guestToken}`,
      ),
    ).toBe(true);
  });
});

describe('GithubGuestPullDetails failures', () => {
  it.each([
    {
      name: 'a 401',
      reply: guestFailures.rejected,
      error: GuestTokenRejectedError,
    },
    {
      name: 'a 404',
      reply: guestFailures.missing,
      error: PullRequestNotFoundError,
    },
    {
      name: 'a 403',
      reply: guestFailures.forbidden,
      error: PullRequestForbiddenError,
    },
    {
      name: 'a spent budget',
      reply: guestFailures.rateLimited,
      error: TrackerRateLimitedError,
    },
    {
      name: 'a 5xx',
      reply: guestFailures.unavailable,
      error: GuestTokenUnavailableError,
    },
  ])('maps $name to its error from every route', async ({ reply, error }) => {
    for (const path of [commentsPath, reviewsPath, requestedPath]) {
      const fixture = new GuestPullDetailsFixture().answer({ path, reply });

      await expect(fixture.read()).rejects.toBeInstanceOf(error);
    }
  });

  it('tells when the budget is back', async () => {
    const fixture = new GuestPullDetailsFixture().refuseEverything(
      guestFailures.rateLimited,
    );

    await expect(fixture.read()).rejects.toMatchObject({
      resetAt: new Date('2100-01-01T00:00:00Z'),
    });
  });

  it('lets an unrecognised refusal through', async () => {
    const fixture = new GuestPullDetailsFixture().answer({
      path: commentsPath,
      reply: { status: 422, body: { message: 'Unprocessable' } },
    });

    await expect(fixture.read()).rejects.toMatchObject({ status: 422 });
  });
});
