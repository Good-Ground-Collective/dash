import {
  appConfig,
  type GithubJson,
} from '#src/__tests__/support/fake-github.ts';
import { FakeGithubGraphql } from '#src/__tests__/support/fake-github-graphql.ts';
import type { GraphqlHttpReply } from '#src/__tests__/support/graphql-http-reply.ts';
import { GithubPullDetails } from '#src/services/github-pull-details/github-pull-details.ts';

/** GraphQL nodes as GitHub returns them for the `DashPullDetails` query, with made-up people. */
export class PullDetailsNodes {
  static readonly RATE_LIMIT = {
    cost: 1,
    remaining: 4_000,
    resetAt: '2099-01-01T00:00:00Z',
  };

  static readonly PERSON = {
    login: 'alex',
    avatarUrl: 'https://avatars.example.com/alex?s=40',
  };

  static connection(
    nodes: GithubJson[],
    totalCount = nodes.length,
  ): GithubJson {
    return { totalCount, nodes };
  }

  /** A pull request with two comments, an approval and a pending review, one opinionated reviewer, six requests of which two are not people or teams, and one closing issue. */
  static pullRequest(overrides: Record<string, GithubJson> = {}): GithubJson {
    return {
      body: 'Fixes the **badge**',
      bodyHTML: '<p>Fixes the <strong>badge</strong></p>',
      comments: PullDetailsNodes.connection([
        PullDetailsNodes.comment({ id: 1, body: 'Looks **good**' }),
        PullDetailsNodes.comment({ id: 2, body: 'Thanks', author: null }),
      ]),
      reviews: PullDetailsNodes.connection([
        PullDetailsNodes.review({ id: 1, state: 'APPROVED' }),
        PullDetailsNodes.review({ id: 2, state: 'PENDING' }),
      ]),
      latestOpinionatedReviews: PullDetailsNodes.connection([
        {
          state: 'APPROVED',
          submittedAt: '2026-12-01T12:00:00Z',
          author: { login: 'alex' },
        },
      ]),
      reviewRequests: PullDetailsNodes.connection([
        PullDetailsNodes.requested({ __typename: 'User', login: 'sam' }),
        PullDetailsNodes.requested({ __typename: 'Bot', login: 'lint-bot' }),
        PullDetailsNodes.requested({
          __typename: 'Mannequin',
          login: 'imported',
        }),
        PullDetailsNodes.requested({
          __typename: 'Team',
          slug: 'core-team',
          name: 'Core team',
        }),
        PullDetailsNodes.requested({ __typename: 'EnterpriseTeam', slug: 'x' }),
        { requestedReviewer: null },
      ]),
      closingIssuesReferences: PullDetailsNodes.connection([
        PullDetailsNodes.issue(),
      ]),
      ...overrides,
    };
  }

  static comment(props: {
    id: number;
    body: string;
    author?: GithubJson | undefined;
  }): GithubJson {
    return {
      url: `https://github.com/acme/app/pull/7#issuecomment-${String(props.id)}`,
      createdAt: '2026-12-01T10:00:00Z',
      body: props.body,
      bodyHTML: props.body === '' ? '' : `<p>${props.body}</p>`,
      author:
        props.author === undefined ? PullDetailsNodes.PERSON : props.author,
    };
  }

  static review(props: { id: number; state: string }): GithubJson {
    const pending = props.state === 'PENDING';
    return {
      url: `https://github.com/acme/app/pull/7#pullrequestreview-${String(props.id)}`,
      state: props.state,
      body: pending ? '' : 'Ship it',
      bodyHTML: pending ? '' : '<p>Ship it</p>',
      submittedAt: pending ? null : '2026-12-01T12:00:00Z',
      commit: pending ? null : { oid: 'c0ffee2' },
      author: PullDetailsNodes.PERSON,
    };
  }

  static issue(): GithubJson {
    return {
      number: 3,
      title: 'Fix login',
      url: 'https://github.com/acme/app/issues/3',
      repository: { nameWithOwner: 'acme/app' },
    };
  }

  static requested(reviewer: GithubJson): GithubJson {
    return { requestedReviewer: reviewer };
  }

  static answering(pullRequest: GithubJson | null): GithubJson {
    return {
      data: {
        rateLimit: PullDetailsNodes.RATE_LIMIT,
        repository: { pullRequest },
      },
    };
  }

  /** A `GithubPullDetails` whose `DashPullDetails` query gets `reply`. */
  static serving(reply: GithubJson | GraphqlHttpReply) {
    const github = new FakeGithubGraphql().on({
      operation: 'DashPullDetails',
      reply: () => reply,
    });
    const details = new GithubPullDetails({
      appId: appConfig.appId,
      privateKey: appConfig.privateKey,
      request: github.request(),
    });
    return { github, details };
  }
}
