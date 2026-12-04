import {
  type ActivityIssue,
  type ActivityPullRequest,
  type ActivityRepository,
  type ActivityRun,
  type GuestActivity,
  type GuestActivityFeed,
  type GuestActivityQuery,
} from '@dash/integrations-core';
import { z } from 'zod';

import type { GithubGuestCheck } from '#src/contracts/github-guest/github-guest-check-response.ts';
import {
  githubGuestPullSchema,
  githubGuestRepositorySchema,
  githubGuestSearchSchema,
  type GithubGuestSearchItem,
  githubGuestUserSchema,
  githubGuestWorkflowRunsSchema,
} from '#src/contracts/github-guest/github-guest-response.ts';
import type { GithubConditionalReads } from '#src/services/github-guest/github-conditional-reads.ts';
import { GithubGuestCheckRecords } from '#src/services/github-guest/github-guest-check-records.ts';
import {
  GithubGuestDefaultBranches,
  type GuestDefaultBranches,
} from '#src/services/github-guest/default-branches/github-guest-default-branches.ts';
import {
  GithubGuestHeadChecks,
  type GuestHeadChecks,
} from '#src/services/github-guest/head-checks/github-guest-head-checks.ts';
import { GithubGuestOrganizationRepositories } from '#src/services/github-guest/default-branches/github-guest-organization-repositories.ts';
import {
  GithubGuestReviewReader,
  type GuestReviewReader,
} from '#src/services/github-guest/github-guest-review-reader.ts';
import type { GithubGuestRoute } from '#src/services/github-guest/github-guest-transport.ts';

/** Each search reads one page of this many items, newest first, and the read says it is partial when a search has more. */
const searchPageSize = 20;

const githubGuestActivityFeedPropsSchema = z.object({
  reads: z.custom<GithubConditionalReads>(),
});

type RouteParameters = Record<string, string | number>;

interface PullRead {
  pullRequest: ActivityPullRequest;
  repository: ActivityRepository;
  runs: ActivityRun[];
  checks: GithubGuestCheck[];
}

/**
 * A person's work in one organization, read with their classic token and nothing else:
 * - the open pull requests that ask for their review (`review-requested:@me`);
 * - their own open pull requests (`author:@me is:open`);
 * - the open issues assigned to them (`assignee:@me is:open`);
 * - for each pull request, its head commit's check runs and statuses, and for their own, the workflow runs that failed on it;
 * - when the query names watched repositories or a rule that could cover some, those repositories' default branches, with their checks and workflow runs.
 *
 * Every read is conditional, so what GitHub says has not changed costs none of the token's
 * rate limit. Nothing is installed on the organization and no webhook is used. A guest token
 * reads no releases or merges, and a pull request's review decision is not on the REST API,
 * so it reads as null.
 */
export class GithubGuestActivityFeed implements GuestActivityFeed {
  private readonly reads: GithubConditionalReads;
  private readonly reviews: GuestReviewReader;
  private readonly headChecks: GuestHeadChecks;
  private readonly defaultBranches: GuestDefaultBranches;

  constructor(props: z.input<typeof githubGuestActivityFeedPropsSchema>) {
    this.reads = githubGuestActivityFeedPropsSchema.parse(props).reads;
    this.reviews = new GithubGuestReviewReader({ reads: this.reads });
    this.headChecks = new GithubGuestHeadChecks({ reads: this.reads });
    this.defaultBranches = new GithubGuestDefaultBranches({
      reads: this.reads,
      headChecks: this.headChecks,
      organizationRepositories: new GithubGuestOrganizationRepositories({
        reads: this.reads,
      }),
    });
  }

  async read(query: GuestActivityQuery): Promise<GuestActivity> {
    const viewer = await this.get({
      query,
      route: 'GET /user',
      schema: githubGuestUserSchema,
    });
    const { review, authored, assigned } = await this.searches(query);

    const reviewPulls = await this.pulls({ query, items: review.items });
    const authoredPulls = await this.pulls({
      query,
      items: authored.items,
      own: true,
    });
    const issues = await this.issues({ query, items: assigned.items });
    const branches = await this.defaultBranches.read({ query });
    const repositories = [
      ...[...reviewPulls, ...authoredPulls].map(({ repository }) => repository),
      ...issues.repositories,
      ...branches.repositories,
    ];

    return {
      viewerLogin: viewer.login,
      repositories: [
        ...new Map(
          repositories.map((repository) => [repository.externalId, repository]),
        ).values(),
      ],
      reviewRequests: reviewPulls.map(({ pullRequest }) => pullRequest),
      authoredPullRequests: authoredPulls.map(({ pullRequest }) => pullRequest),
      mergedPullRequests: [],
      releases: [],
      releaseReads: [],
      failedRuns: [
        ...new Map(
          [...authoredPulls.flatMap((pull) => pull.runs), ...branches.runs].map(
            (run) => [run.externalId, run],
          ),
        ).values(),
      ],
      defaultBranches: branches.branches,
      checks: [
        ...authoredPulls.flatMap(({ pullRequest, checks }) =>
          GithubGuestCheckRecords.failingChecks({ pullRequest, checks }),
        ),
        ...branches.checks,
      ],
      assignedIssues: issues.issues,
      defaultBranchNotice: branches.notice,
      truncated:
        [review, authored, assigned].some(
          ({ totalCount, items }) => totalCount > items.length,
        ) || branches.truncated,
    };
  }

  private async searches(query: GuestActivityQuery) {
    return {
      review: await this.search({
        query,
        terms: 'is:pr is:open review-requested:@me',
      }),
      authored: await this.search({
        query,
        terms: 'is:pr is:open author:@me',
      }),
      assigned: await this.search({
        query,
        terms: 'is:issue is:open assignee:@me',
      }),
    };
  }

  private async search(props: { query: GuestActivityQuery; terms: string }) {
    return this.get({
      query: props.query,
      route: 'GET /search/issues',
      parameters: {
        q: `${props.terms} archived:false org:${props.query.organization}`,
        sort: 'updated',
        order: 'desc',
        per_page: searchPageSize,
      },
      schema: githubGuestSearchSchema,
    });
  }

  private async pulls(props: {
    query: GuestActivityQuery;
    items: readonly GithubGuestSearchItem[];
    own?: boolean;
  }): Promise<PullRead[]> {
    const reads: PullRead[] = [];
    for (const item of props.items) {
      const [owner = '', repo = ''] = item.repository.split('/');
      const pull = await this.get({
        query: props.query,
        route: 'GET /repos/{owner}/{repo}/pulls/{pull_number}',
        parameters: { owner, repo, pull_number: item.number },
        schema: githubGuestPullSchema,
      });
      const latestReviews = await this.reviews.latest({
        query: props.query,
        owner,
        repo,
        pullNumber: item.number,
      });
      const { checks, readable } = await this.headChecks.read({
        query: props.query,
        fullName: pull.repository.fullName,
        sha: pull.headSha,
      });
      const pullRequest = pull.pullRequest({
        checks: readable ? GithubGuestCheckRecords.rollup(checks) : null,
        checksUnreadable: !readable,
        latestReviews,
      });
      reads.push({
        pullRequest,
        repository: pull.repository,
        checks,
        runs:
          props.own === true
            ? await this.failedRuns({
                query: props.query,
                pullRequest,
                fullName: pull.repository.fullName,
              })
            : [],
      });
    }
    return reads;
  }

  private async issues(props: {
    query: GuestActivityQuery;
    items: readonly GithubGuestSearchItem[];
  }): Promise<{ issues: ActivityIssue[]; repositories: ActivityRepository[] }> {
    const repositories = new Map<string, ActivityRepository>();
    const issues: ActivityIssue[] = [];
    for (const item of props.items) {
      const [owner = '', repo = ''] = item.repository.split('/');
      const repository =
        repositories.get(item.repository) ??
        (await this.get({
          query: props.query,
          route: 'GET /repos/{owner}/{repo}',
          parameters: { owner, repo },
          schema: githubGuestRepositorySchema,
        }));
      repositories.set(item.repository, repository);
      issues.push({
        provider: 'github',
        externalId: item.nodeId,
        url: item.url,
        repositoryId: repository.externalId,
        number: item.number,
        title: item.title,
        author: item.author,
        authorAvatarUrl: item.authorAvatarUrl,
        assignees: item.assignees,
        updatedAt: item.updatedAt,
      });
    }
    return { issues, repositories: [...repositories.values()] };
  }

  /** The latest run of each workflow on the pull request's head, when it failed. */
  private async failedRuns(props: {
    query: GuestActivityQuery;
    pullRequest: ActivityPullRequest;
    fullName: string;
  }): Promise<ActivityRun[]> {
    const [owner = '', repo = ''] = props.fullName.split('/');
    const runs = await this.getOrNothing({
      query: props.query,
      route: 'GET /repos/{owner}/{repo}/actions/runs',
      parameters: {
        owner,
        repo,
        head_sha: props.pullRequest.headSha,
        per_page: 50,
      },
      schema: githubGuestWorkflowRunsSchema,
    });
    return GithubGuestCheckRecords.failedRuns({
      pullRequest: props.pullRequest,
      runs: runs ?? [],
    });
  }

  private async getOrNothing<S extends z.ZodType>(props: {
    query: GuestActivityQuery;
    route: GithubGuestRoute;
    parameters: RouteParameters;
    schema: S;
  }): Promise<z.output<S> | null> {
    const read = await this.reads.getOrNothing({
      scope: props.query.connectionId,
      route: props.route,
      parameters: props.parameters,
      token: props.query.token,
      schema: props.schema,
    });
    return read?.data ?? null;
  }

  private async get<S extends z.ZodType>(props: {
    query: GuestActivityQuery;
    route: GithubGuestRoute;
    parameters?: RouteParameters | undefined;
    schema: S;
  }): Promise<z.output<S>> {
    const { data } = await this.reads.get({
      scope: props.query.connectionId,
      route: props.route,
      parameters: props.parameters,
      token: props.query.token,
      schema: props.schema,
    });
    return data;
  }
}
