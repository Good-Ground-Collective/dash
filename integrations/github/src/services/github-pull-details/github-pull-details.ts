import {
  type PullRequestDetails,
  PullRequestForbiddenError,
  PullRequestNotFoundError,
  PullRequestRateLimitedError,
  type PullRequestDetailsQuery,
  pullRequestDetailsQuerySchema,
  type PullRequestDetailsReader,
  TrackerRateLimitedError,
} from '@dash/integrations-core';
import { z } from 'zod';

import { githubAppConfigSchema } from '#src/contracts/github-app-config.ts';
import { nestedClosingIssueForbidden } from '#src/contracts/github-pull-details/github-pull-details-tolerance.ts';
import { githubPullDetailsQuery } from '#src/contracts/github-pull-details/github-pull-details-query.ts';
import { GithubPullDetailsRecords } from '#src/contracts/github-pull-details/github-pull-details-records.ts';
import { githubPullDetailsDataSchema } from '#src/contracts/github-pull-details/github-pull-details-response.ts';
import type { GithubRequest } from '#src/contracts/github-request.ts';
import { GithubGraphqlError } from '#src/errors.ts';
import { githubFailureStatusSchema } from '#src/contracts/github-failure-status.ts';
import {
  AppGithubGraphql,
  type GithubGraphql,
} from '#src/services/github-graphql/github-graphql.ts';
import { GithubReadBudget } from '#src/services/github-read-budget/github-read-budget.ts';

const missingRepositoryErrors = new Set(['NOT_FOUND']);

const githubPullDetailsPropsSchema = githubAppConfigSchema
  .pick({ appId: true, privateKey: true })
  .extend({
    request: z.custom<GithubRequest>((value) => value instanceof Function),
  });

/**
 * A pull request's conversation, reviewers and linked issues, read as the App's
 * installation with one `DashPullDetails` query by repository and number. Rejects as
 * `PullRequestDetailsReader` says: a missing repository or pull request is not found, a
 * FORBIDDEN answer is the App lacking the permission, and a spent budget is rate limiting.
 *
 * These on-demand reads are deliberately exempt from `GithubReadBudget`'s low-budget guard:
 * each is a single query, so callers are expected to cache the result. The meter here only
 * validates and records `rateLimit`.
 */
export class GithubPullDetails implements PullRequestDetailsReader {
  private readonly graphql: GithubGraphql;

  constructor(props: z.input<typeof githubPullDetailsPropsSchema>) {
    this.graphql = new AppGithubGraphql(
      githubPullDetailsPropsSchema.parse(props),
    );
  }

  async read(query: PullRequestDetailsQuery): Promise<PullRequestDetails> {
    const parsed = pullRequestDetailsQuerySchema.parse(query);
    const [owner = '', name = ''] = parsed.repository.split('/');
    const call = new GithubReadBudget().meter(
      await this.graphql.forInstallation(parsed.installationId),
    );

    const data = await GithubPullDetails.guarded(parsed, async () =>
      GithubReadBudget.translated(async () =>
        githubPullDetailsDataSchema.parse(
          await call({
            query: githubPullDetailsQuery,
            variables: { owner, name, number: parsed.number },
            tolerate: missingRepositoryErrors,
            tolerateNested: nestedClosingIssueForbidden,
          }),
        ),
      ),
    );
    const pullRequest = data.repository?.pullRequest ?? null;
    if (pullRequest === null) {
      throw new PullRequestNotFoundError(parsed);
    }
    return GithubPullDetailsRecords.details(pullRequest);
  }

  private static async guarded<T>(
    query: PullRequestDetailsQuery,
    read: () => Promise<T>,
  ): Promise<T> {
    try {
      return await read();
    } catch (error) {
      if (error instanceof TrackerRateLimitedError) {
        throw new PullRequestRateLimitedError({
          repository: query.repository,
          resetAt: error.resetAt,
          cause: error,
        });
      }
      const status = githubFailureStatusSchema.safeParse(error);
      if (status.success && status.data.status === 404) {
        throw new PullRequestNotFoundError(query);
      }
      if (
        (status.success && status.data.status === 403) ||
        (error instanceof GithubGraphqlError &&
          error.types.includes('FORBIDDEN'))
      ) {
        throw new PullRequestForbiddenError({
          repository: query.repository,
          cause: error,
        });
      }
      throw error;
    }
  }
}
