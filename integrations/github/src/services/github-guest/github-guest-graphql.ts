import type { PullRequestClosingIssue } from '@dash/integrations-core';
import { z } from 'zod';

import {
  githubGuestClosingIssuesDataSchema,
  githubGuestClosingIssuesQuery,
} from '#src/contracts/github-guest/github-guest-closing-issues.ts';
import { GithubPullDetailsRecords } from '#src/contracts/github-pull-details/github-pull-details-records.ts';
import { nestedClosingIssueForbidden } from '#src/contracts/github-pull-details/github-pull-details-tolerance.ts';
import type { GithubRequest } from '#src/contracts/github-request.ts';
import { GithubGraphqlTransport } from '#src/services/github-graphql/github-graphql-transport.ts';
import { GithubGuestCalls } from '#src/services/github-guest/github-guest-calls.ts';

const githubGuestGraphqlPropsSchema = z.object({
  request: z.custom<GithubRequest>((value) => value instanceof Function),
});

/** The issues a pull request closes when it merges. */
export interface GuestClosingIssues {
  closingIssues: PullRequestClosingIssue[];
  truncated: boolean;
}

export interface GuestGraphql {
  /**
   * The issues the pull request closes, or null when the repository or pull request is
   * hidden from the token. A 401 rejects with `GuestTokenRejectedError`, a spent budget with
   * `TrackerRateLimitedError` and a 5xx with `GuestTokenUnavailableError`. A GraphQL error
   * about the pull request itself, such as FORBIDDEN, rejects with `GithubGraphqlError`, and
   * any other HTTP refusal passes through.
   */
  closingIssues(props: {
    token: string;
    repository: string;
    number: number;
  }): Promise<GuestClosingIssues | null>;
}

const missingRepositoryErrors = new Set(['NOT_FOUND']);

/**
 * GraphQL with a person's own token for the one thing REST cannot say: which issues a pull
 * request closes. It sends one fixed, query-only document and has no way to send another, so
 * a guest token never writes through it. Each call spends points from the token's GraphQL
 * budget, so callers cache what it returns.
 */
export class GithubGuestGraphql implements GuestGraphql {
  private readonly transport: GithubGraphqlTransport;

  constructor(props: z.input<typeof githubGuestGraphqlPropsSchema>) {
    this.transport = new GithubGraphqlTransport({
      request: githubGuestGraphqlPropsSchema.parse(props).request,
    });
  }

  async closingIssues(props: {
    token: string;
    repository: string;
    number: number;
  }): Promise<GuestClosingIssues | null> {
    const [owner = '', name = ''] = props.repository.split('/');

    const data = await GithubGuestCalls.call(async () =>
      this.transport.send({
        token: props.token,
        query: githubGuestClosingIssuesQuery,
        variables: { owner, name, number: props.number },
        tolerate: missingRepositoryErrors,
        tolerateNested: nestedClosingIssueForbidden,
      }),
    );

    const pullRequest =
      githubGuestClosingIssuesDataSchema.parse(data).repository?.pullRequest ??
      null;
    if (pullRequest === null) {
      return null;
    }
    const connection = pullRequest.closingIssuesReferences;
    return {
      closingIssues: GithubPullDetailsRecords.closingIssues(connection),
      truncated: GithubPullDetailsRecords.closingIssuesTruncated(connection),
    };
  }
}
