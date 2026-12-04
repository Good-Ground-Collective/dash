import type {
  ActivityPullRequest,
  ActivityRepository,
  GuestActivityQuery,
} from '@dash/integrations-core';
import { z } from 'zod';

import {
  githubGuestPullSchema,
  githubGuestSearchSchema,
} from '#src/contracts/github-guest/github-guest-response.ts';
import type { GithubConditionalReads } from '#src/services/github-guest/github-conditional-reads.ts';

/** One page of this many merged pull requests, most recently updated first; the read says it is partial when the search has more. */
const mergedSearchPageSize = 20;

const githubGuestMergedPullRequestsPropsSchema = z.object({
  reads: z.custom<GithubConditionalReads>(),
});

/** The person's pull requests merged since the query's `since`, with their repositories. `truncated` is true when the search has more than one page holds. */
export interface MergedPullRequestsRead {
  pullRequests: ActivityPullRequest[];
  repositories: ActivityRepository[];
  truncated: boolean;
}

/** Reads the pull requests a person authored that were merged recently, with their own token. */
export interface GuestMergedPullRequests {
  /** Reads nothing when the query has no `since`. */
  read(props: { query: GuestActivityQuery }): Promise<MergedPullRequestsRead>;
}

/**
 * One search for the person's merged pull requests in the organization, then each one's
 * pull request read, both conditional: a merged pull request never changes, so after the
 * first read of it a repeat costs none of the token's rate limit. A merged pull request
 * carries no checks, reviews or failed runs, and the issues it closed are not on the REST
 * API, so they read as none.
 */
export class GithubGuestMergedPullRequests implements GuestMergedPullRequests {
  private readonly reads: GithubConditionalReads;

  constructor(props: z.input<typeof githubGuestMergedPullRequestsPropsSchema>) {
    this.reads = githubGuestMergedPullRequestsPropsSchema.parse(props).reads;
  }

  async read(props: {
    query: GuestActivityQuery;
  }): Promise<MergedPullRequestsRead> {
    const { query } = props;
    const read: MergedPullRequestsRead = {
      pullRequests: [],
      repositories: [],
      truncated: false,
    };
    if (query.since === undefined) {
      return read;
    }

    const { data: search } = await this.reads.get({
      scope: query.connectionId,
      route: 'GET /search/issues',
      parameters: {
        q: `is:pr is:merged author:@me merged:>=${GithubGuestMergedPullRequests.searchDate(query.since)} archived:false org:${query.organization}`,
        sort: 'updated',
        order: 'desc',
        per_page: mergedSearchPageSize,
      },
      token: query.token,
      schema: githubGuestSearchSchema,
    });
    read.truncated = search.totalCount > search.items.length;

    for (const item of search.items) {
      const [owner = '', repo = ''] = item.repository.split('/');
      const { data: pull } = await this.reads.get({
        scope: query.connectionId,
        route: 'GET /repos/{owner}/{repo}/pulls/{pull_number}',
        parameters: { owner, repo, pull_number: item.number },
        token: query.token,
        schema: githubGuestPullSchema,
      });
      read.pullRequests.push(
        pull.pullRequest({
          checks: null,
          checksUnreadable: false,
          latestReviews: [],
        }),
      );
      read.repositories.push(pull.repository);
    }
    return read;
  }

  /** GitHub's search takes whole seconds in UTC. */
  private static searchDate(since: string): string {
    return new Date(since).toISOString().replace(/\.\d{3}Z$/u, 'Z');
  }
}
