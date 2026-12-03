import {
  GuestTokenRejectedError,
  GuestTokenUnavailableError,
  type PullRequestClosingIssue,
  TrackerRateLimitedError,
} from '@dash/integrations-core';
import { z } from 'zod';

import { githubErrorStatusSchema } from '#src/contracts/github-error-status/github-error-status.ts';
import {
  githubGuestClosingIssuesDataSchema,
  githubGuestClosingIssuesQuery,
} from '#src/contracts/github-guest/github-guest-closing-issues.ts';
import { GithubPullDetailsRecords } from '#src/contracts/github-pull-details/github-pull-details-records.ts';
import type { GithubRequest } from '#src/contracts/github-request.ts';
import { GithubGraphqlError, GithubRateLimitedError } from '#src/errors.ts';
import { GithubGraphqlTransport } from '#src/services/github-graphql/github-graphql-transport.ts';
import { nestedPullRequestForbidden } from '#src/services/github-graphql/github-nested-tolerance.ts';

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

    let data;
    try {
      data = await this.transport.send({
        token: props.token,
        query: githubGuestClosingIssuesQuery,
        variables: { owner, name, number: props.number },
        tolerate: missingRepositoryErrors,
        tolerateNested: nestedPullRequestForbidden,
      });
    } catch (error) {
      if (error instanceof GithubRateLimitedError) {
        throw new TrackerRateLimitedError({
          provider: 'github',
          resetAt: error.resetAt,
          cause: error,
        });
      }
      const status = githubErrorStatusSchema.safeParse(error).data?.status;
      if (status === 401) {
        throw new GuestTokenRejectedError({ provider: 'github', cause: error });
      }
      if (
        !(error instanceof GithubGraphqlError) &&
        (status === undefined || status >= 500)
      ) {
        throw new GuestTokenUnavailableError({
          provider: 'github',
          cause: error,
        });
      }
      throw error;
    }

    const pullRequest =
      githubGuestClosingIssuesDataSchema.parse(data).repository?.pullRequest ??
      null;
    if (pullRequest === null) {
      return null;
    }
    const connection = pullRequest.closingIssuesReferences;
    return {
      closingIssues: GithubPullDetailsRecords.closingIssues(connection),
      truncated: GithubPullDetailsRecords.isTruncated(connection),
    };
  }
}
