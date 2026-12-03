import {
  PullRequestForbiddenError,
  PullRequestNotFoundError,
  PullRequestRateLimitedError,
  pullRequestDetailsSchema,
} from '@dash/integrations-core';
import { describe, expect, it } from 'vitest';

import { GraphqlHttpReply } from '#src/__tests__/support/graphql-http-reply.ts';
import { PullDetailsNodes } from '#src/__tests__/support/pull-details/pull-details-nodes.ts';

const query = { installationId: '42', repository: 'acme/app', number: 7 };
const person = PullDetailsNodes.PERSON;
const { pullRequest, answering, serving, connection } = PullDetailsNodes;

describe('GithubPullDetails mapping', () => {
  it('maps the conversation and reviewers', async () => {
    const { details } = serving(answering(pullRequest()));

    const result = pullRequestDetailsSchema.parse(await details.read(query));

    expect(result.comments).toEqual([
      {
        author: person,
        body: 'Looks **good**',
        bodyHtml: '<p>Looks **good**</p>',
        createdAt: '2026-12-01T10:00:00Z',
        url: 'https://github.com/acme/app/pull/7#issuecomment-1',
      },
      {
        author: { login: 'ghost', avatarUrl: null },
        body: 'Thanks',
        bodyHtml: '<p>Thanks</p>',
        createdAt: '2026-12-01T10:00:00Z',
        url: 'https://github.com/acme/app/pull/7#issuecomment-2',
      },
    ]);
    expect(result.reviews).toEqual([
      {
        author: person,
        state: 'APPROVED',
        body: 'Ship it',
        bodyHtml: '<p>Ship it</p>',
        submittedAt: '2026-12-01T12:00:00Z',
        commitSha: 'c0ffee2',
        url: 'https://github.com/acme/app/pull/7#pullrequestreview-1',
      },
    ]);
    expect(result.reviewers).toEqual([
      { login: 'alex', state: 'APPROVED', submittedAt: '2026-12-01T12:00:00Z' },
    ]);
  });

  it('maps the closing issues', async () => {
    const { details } = serving(answering(pullRequest()));

    await expect(details.read(query)).resolves.toMatchObject({
      closingIssues: [
        {
          repository: 'acme/app',
          number: 3,
          title: 'Fix login',
          url: 'https://github.com/acme/app/issues/3',
        },
      ],
      truncated: false,
    });
  });
});

describe('GithubPullDetails reviewers', () => {
  it('names the reviewer ghost when the account is deleted', async () => {
    const { details } = serving(
      answering(
        pullRequest({
          latestOpinionatedReviews: connection([
            {
              state: 'CHANGES_REQUESTED',
              submittedAt: '2026-12-01T12:00:00Z',
              author: null,
            },
          ]),
        }),
      ),
    );

    const result = await details.read(query);

    expect(result.reviewers).toEqual([
      {
        login: 'ghost',
        state: 'CHANGES_REQUESTED',
        submittedAt: '2026-12-01T12:00:00Z',
      },
    ]);
  });

  it('maps requested users, bots, mannequins and teams, and skips a type it does not know', async () => {
    const { details } = serving(answering(pullRequest()));

    await expect(details.read(query)).resolves.toMatchObject({
      requestedReviewers: [
        { kind: 'user', name: 'sam' },
        { kind: 'user', name: 'lint-bot' },
        { kind: 'user', name: 'imported' },
        { kind: 'team', name: 'core-team' },
      ],
    });
  });
});

describe('GithubPullDetails requests', () => {
  it('sends the named query with variables only, as the installation, selecting rateLimit', async () => {
    const { github, details } = serving(answering(pullRequest()));

    await details.read(query);

    expect(github.callsTo('DashPullDetails')).toEqual([
      {
        operation: 'DashPullDetails',
        variables: { owner: 'acme', name: 'app', number: 7 },
        authorization: 'token ghs_installation',
      },
    ]);
    expect(github.documents.get('DashPullDetails')).toContain(
      'rateLimit { cost remaining resetAt }',
    );
  });
});

describe('GithubPullDetails truncation', () => {
  it.each([
    { field: 'comments', node: PullDetailsNodes.comment({ id: 9, body: '' }) },
    {
      field: 'reviews',
      node: PullDetailsNodes.review({ id: 9, state: 'COMMENTED' }),
    },
    {
      field: 'latestOpinionatedReviews',
      node: {
        state: 'APPROVED',
        submittedAt: '2026-12-01T12:00:00Z',
        author: { login: 'alex' },
      },
    },
    { field: 'closingIssuesReferences', node: PullDetailsNodes.issue() },
    {
      field: 'reviewRequests',
      node: PullDetailsNodes.requested({ __typename: 'User', login: 'sam' }),
    },
  ])(
    'reports more $field than came back as truncated',
    async ({ field, node }) => {
      const { details } = serving(
        answering(pullRequest({ [field]: connection([node], 90) })),
      );

      await expect(details.read(query)).resolves.toMatchObject({
        truncated: true,
      });
    },
  );

  it('does not report truncation because pending reviews were dropped', async () => {
    const { details } = serving(answering(pullRequest()));

    await expect(details.read(query)).resolves.toMatchObject({
      truncated: false,
    });
  });
});

describe('GithubPullDetails failures', () => {
  it('rejects a null pull request as not found', async () => {
    const { details } = serving(answering(null));

    await expect(details.read(query)).rejects.toBeInstanceOf(
      PullRequestNotFoundError,
    );
  });

  it('rejects a repository GitHub hides as not found', async () => {
    const { details } = serving({
      data: { rateLimit: PullDetailsNodes.RATE_LIMIT, repository: null },
      errors: [{ type: 'NOT_FOUND', message: 'Could not resolve' }],
    });

    await expect(details.read(query)).rejects.toBeInstanceOf(
      PullRequestNotFoundError,
    );
  });

  it('rejects a FORBIDDEN answer as the App lacking the permission', async () => {
    const { details } = serving({
      data: { rateLimit: PullDetailsNodes.RATE_LIMIT, repository: null },
      errors: [
        {
          type: 'FORBIDDEN',
          message: 'Resource not accessible by integration',
        },
      ],
    });

    await expect(details.read(query)).rejects.toBeInstanceOf(
      PullRequestForbiddenError,
    );
  });

  it('rejects a spent budget as rate limited, with when it is back', async () => {
    const { details } = serving(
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

    await expect(details.read(query)).rejects.toBeInstanceOf(
      PullRequestRateLimitedError,
    );
    await expect(details.read(query)).rejects.toMatchObject({
      resetAt: new Date('2100-01-01T00:00:00Z'),
    });
  });

  it('lets any other GraphQL error through', async () => {
    const { details } = serving({
      data: null,
      errors: [{ type: 'INTERNAL', message: 'boom' }],
    });

    await expect(details.read(query)).rejects.toMatchObject({
      name: 'GithubGraphqlError',
    });
  });
});

describe('GithubPullDetails HTTP failures', () => {
  it('rejects an HTTP 404 as not found', async () => {
    const { details } = serving(
      new GraphqlHttpReply({
        status: 404,
        headers: {},
        body: { message: 'Not Found' },
      }),
    );

    await expect(details.read(query)).rejects.toBeInstanceOf(
      PullRequestNotFoundError,
    );
  });

  it('rejects an HTTP 403 without rate-limit headers as forbidden', async () => {
    const { details } = serving(
      new GraphqlHttpReply({
        status: 403,
        headers: {},
        body: { message: 'Forbidden' },
      }),
    );

    await expect(details.read(query)).rejects.toBeInstanceOf(
      PullRequestForbiddenError,
    );
  });
});

const issues = ['repository', 'pullRequest', 'closingIssuesReferences'];
const forbiddenPaths = [
  { name: 'at the repository', path: ['repository'] },
  { name: 'at the pull request', path: ['repository', 'pullRequest'] },
  { name: 'with an empty path', path: [] },
  { name: 'at the nulled closing issues connection', path: issues },
  ...[
    'comments',
    'reviews',
    'latestOpinionatedReviews',
    'reviewRequests',
  ].flatMap((field) => [
    {
      name: `at ${field}`,
      path: ['repository', 'pullRequest', field],
    },
    {
      name: `inside ${field}`,
      path: ['repository', 'pullRequest', field, 'nodes', 0],
    },
  ]),
];

describe('GithubPullDetails FORBIDDEN depth', () => {
  const message = 'Resource not accessible by integration';
  const rateLimit = PullDetailsNodes.RATE_LIMIT;

  it.each(forbiddenPaths)(
    'rejects a FORBIDDEN $name as forbidden',
    async ({ path }) => {
      const { details } = serving({
        data: { rateLimit, repository: null },
        errors: [{ type: 'FORBIDDEN', message, path }],
      });

      await expect(details.read(query)).rejects.toBeInstanceOf(
        PullRequestForbiddenError,
      );
    },
  );

  it('drops a closing issue the App cannot see and returns the rest', async () => {
    const closing = connection([PullDetailsNodes.issue(), null], 2);
    const { details } = serving({
      data: {
        rateLimit,
        repository: {
          pullRequest: pullRequest({ closingIssuesReferences: closing }),
        },
      },
      errors: [{ type: 'FORBIDDEN', message, path: [...issues, 'nodes', 1] }],
    });

    const result = await details.read(query);

    expect(result.closingIssues.map(({ number }) => number)).toEqual([3]);
    expect(result.comments).toHaveLength(2);
    expect(result.truncated).toBe(true);
  });

  it('is not truncated when every closing issue came back', async () => {
    const closing = connection([PullDetailsNodes.issue()], 1);
    const { details } = serving(
      answering(pullRequest({ closingIssuesReferences: closing })),
    );

    expect(await details.read(query)).toMatchObject({ truncated: false });
  });
});
