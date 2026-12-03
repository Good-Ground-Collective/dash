import {
  GuestTokenRejectedError,
  GuestTokenUnavailableError,
  PullRequestForbiddenError,
  PullRequestNotFoundError,
  TrackerRateLimitedError,
} from '@dash/integrations-core';
import { request } from '@octokit/request';
import { describe, expect, it } from 'vitest';

import { FakeGithubGraphql } from '#src/__tests__/support/fake-github-graphql.ts';
import type { GithubJson } from '#src/__tests__/support/fake-github.ts';
import { GraphqlHttpReply } from '#src/__tests__/support/graphql-http-reply.ts';
import { GithubGraphqlError } from '#src/errors.ts';
import { GithubGuestGraphql } from '#src/services/github-guest/github-guest-graphql.ts';
import {
  commentsPath,
  GuestPullDetailsFixture,
  guestToken,
} from '#src/services/github-guest/__tests__/support/guest-pull-details-fixture.ts';

const { issue, connection } = GuestPullDetailsFixture;
const nodePath = [
  'repository',
  'pullRequest',
  'closingIssuesReferences',
  'nodes',
  1,
];
const hidden = { data: { repository: null } };

describe('GithubGuestGraphql closing issues', () => {
  it('maps the closing issues and reports more than came back as truncated', async () => {
    const fixture = new GuestPullDetailsFixture().closingIssues(
      connection([issue(3), issue(4, 'acme-widgets/other')], 14),
    );

    await expect(fixture.read()).resolves.toMatchObject({
      closingIssues: [
        {
          repository: 'acme-widgets/storefront',
          number: 3,
          title: 'Issue 3',
          url: 'https://github.com/acme-widgets/storefront/issues/3',
        },
        { repository: 'acme-widgets/other', number: 4 },
      ],
      truncated: true,
    });
  });

  it('sends the one fixed query-only document, by variables, with the guest token', async () => {
    const fixture = new GuestPullDetailsFixture();

    await fixture.read();

    expect(fixture.graphql.calls).toEqual([
      {
        operation: 'DashGuestClosingIssues',
        variables: { owner: 'acme-widgets', name: 'storefront', number: 7 },
        authorization: `token ${guestToken}`,
      },
    ]);
    const document =
      fixture.graphql.documents.get('DashGuestClosingIssues') ?? '';
    expect(document.trim().startsWith('query DashGuestClosingIssues(')).toBe(
      true,
    );
    expect(document).not.toMatch(/mutation|subscription/iu);
  });
});

describe('GithubGuestGraphql HTTP failures', () => {
  const replying = (status: number) =>
    new GuestPullDetailsFixture().graphqlAnswer(
      new GraphqlHttpReply({
        status,
        headers: {},
        body: { message: 'refused' },
      }),
    );

  it('maps a rejected token to GuestTokenRejectedError', async () => {
    const fixture = new GuestPullDetailsFixture();
    fixture.graphql.rejectToken(guestToken);

    await expect(fixture.read()).rejects.toBeInstanceOf(
      GuestTokenRejectedError,
    );
  });

  it('maps a 5xx to GuestTokenUnavailableError', async () => {
    await expect(replying(502).read()).rejects.toBeInstanceOf(
      GuestTokenUnavailableError,
    );
  });

  it('maps a 403 to forbidden and a 404 to not found', async () => {
    await expect(replying(403).read()).rejects.toBeInstanceOf(
      PullRequestForbiddenError,
    );
    await expect(replying(404).read()).rejects.toBeInstanceOf(
      PullRequestNotFoundError,
    );
  });

  it('maps a spent GraphQL budget to TrackerRateLimitedError with when it is back', async () => {
    const fixture = new GuestPullDetailsFixture().graphqlAnswer(
      new GraphqlHttpReply({
        status: 200,
        headers: { 'x-ratelimit-reset': '4102444800' },
        body: {
          data: null,
          errors: [
            { type: 'RATE_LIMITED', message: 'API rate limit exceeded' },
          ],
        },
      }),
    );

    await expect(fixture.read()).rejects.toBeInstanceOf(
      TrackerRateLimitedError,
    );
    await expect(fixture.read()).rejects.toMatchObject({
      resetAt: new Date('2100-01-01T00:00:00Z'),
    });
  });
});

describe('GithubGuestGraphql root FORBIDDEN', () => {
  const pullRequestPath = ['repository', 'pullRequest'];
  it.each([
    { name: 'at the repository', path: ['repository'] },
    { name: 'at the pull request', path: pullRequestPath },
    { name: 'with an empty path', path: [] },
    {
      name: 'at the nulled closing issues connection',
      path: nodePath.slice(0, 3),
    },
    ...[
      'comments',
      'reviews',
      'latestOpinionatedReviews',
      'reviewRequests',
    ].flatMap((field) => [
      { name: `at ${field}`, path: [...pullRequestPath, field] },
      {
        name: `inside ${field}`,
        path: [...pullRequestPath, field, 'nodes', 0],
      },
    ]),
  ])(
    'maps a FORBIDDEN $name to PullRequestForbiddenError',
    async ({ path }) => {
      const fixture = new GuestPullDetailsFixture().graphqlAnswer({
        ...hidden,
        errors: [{ type: 'FORBIDDEN', message: 'nope', path }],
      });

      await expect(fixture.read()).rejects.toBeInstanceOf(
        PullRequestForbiddenError,
      );
    },
  );

  it('maps a FORBIDDEN with no path to PullRequestForbiddenError', async () => {
    const fixture = new GuestPullDetailsFixture().graphqlAnswer({
      ...hidden,
      errors: [{ type: 'FORBIDDEN', message: 'nope' }],
    });

    await expect(fixture.read()).rejects.toBeInstanceOf(
      PullRequestForbiddenError,
    );
  });
});

describe('GithubGuestGraphql nested FORBIDDEN', () => {
  it('drops a closing issue the token cannot see and returns the rest', async () => {
    const fixture = new GuestPullDetailsFixture()
      .answer({
        path: commentsPath,
        reply: { body: [GuestPullDetailsFixture.comment(1)] },
      })
      .graphqlAnswer({
        data: {
          repository: {
            pullRequest: {
              closingIssuesReferences: connection([issue(3), null], 2),
            },
          },
        },
        errors: [
          { type: 'FORBIDDEN', message: 'not accessible', path: nodePath },
        ],
      });

    const result = await fixture.read();

    expect(result.closingIssues.map(({ number }) => number)).toEqual([3]);
    expect(result.comments).toHaveLength(1);
    expect(result.truncated).toBe(true);
  });

  it('is not truncated when every closing issue came back', async () => {
    const fixture = new GuestPullDetailsFixture().closingIssues(
      connection([issue(3)], 1),
    );

    await expect(fixture.read()).resolves.toMatchObject({ truncated: false });
  });
});

describe('GithubGuestGraphql other answers', () => {
  it('rejects a repository or pull request GitHub hides as not found', async () => {
    const repository = new GuestPullDetailsFixture().graphqlAnswer({
      ...hidden,
      errors: [{ type: 'NOT_FOUND', message: 'nope', path: ['repository'] }],
    });
    const pullRequest = new GuestPullDetailsFixture().graphqlAnswer({
      data: { repository: { pullRequest: null } },
    });

    await expect(repository.read()).rejects.toBeInstanceOf(
      PullRequestNotFoundError,
    );
    await expect(pullRequest.read()).rejects.toBeInstanceOf(
      PullRequestNotFoundError,
    );
  });

  it('lets any other GraphQL error through', async () => {
    const fixture = new GuestPullDetailsFixture().graphqlAnswer({
      ...hidden,
      errors: [{ type: 'INTERNAL', message: 'boom' }],
    });

    await expect(fixture.read()).rejects.toMatchObject({
      name: 'GithubGraphqlError',
    });
  });
});

describe('GithubGuestGraphql.closingIssues directly', () => {
  const closing = (props: {
    request: ReturnType<FakeGithubGraphql['request']>;
  }) =>
    new GithubGuestGraphql({ request: props.request }).closingIssues({
      token: guestToken,
      repository: 'acme-widgets/storefront',
      number: 7,
    });
  const answering = (reply: GithubJson) =>
    closing({
      request: new FakeGithubGraphql()
        .on({ operation: 'DashGuestClosingIssues', reply: () => reply })
        .request(),
    });

  it('answers null for a repository GitHub says is not found', async () => {
    await expect(
      answering({
        ...hidden,
        errors: [{ type: 'NOT_FOUND', message: 'nope', path: ['repository'] }],
      }),
    ).resolves.toBeNull();
  });

  it('answers null for a pull request GitHub does not have', async () => {
    await expect(
      answering({ data: { repository: { pullRequest: null } } }),
    ).resolves.toBeNull();
  });

  it('rejects a FORBIDDEN at the pull request with GithubGraphqlError', async () => {
    const rejection = answering({
      ...hidden,
      errors: [
        {
          type: 'FORBIDDEN',
          message: 'nope',
          path: ['repository', 'pullRequest'],
        },
      ],
    });

    await expect(rejection).rejects.toBeInstanceOf(GithubGraphqlError);
    await expect(rejection).rejects.toMatchObject({ types: ['FORBIDDEN'] });
  });

  it('maps a failure that never reached GitHub to GuestTokenUnavailableError', async () => {
    const failing = request.defaults({
      request: {
        fetch: async () => Promise.reject(new TypeError('fetch failed')),
      },
    });

    await expect(closing({ request: failing })).rejects.toBeInstanceOf(
      GuestTokenUnavailableError,
    );
  });
});
