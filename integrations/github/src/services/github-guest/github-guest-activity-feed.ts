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

import {
  type GithubGuestCheck,
  githubGuestCheckRunsSchema,
  githubGuestCommitStatusSchema,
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

/** The checks found on a head commit. `readable` is false when GitHub refused the token the check runs, which leaves any statuses a part of the picture, not all of it. */
interface HeadChecks {
  checks: GithubGuestCheck[];
  readable: boolean;
}

/**
 * A person's work in one organization, read with their fine-grained token and nothing else:
 * - the open pull requests that ask for their review (`review-requested:@me`);
 * - their own open pull requests (`author:@me is:open`);
 * - the open issues assigned to them (`assignee:@me is:open`);
 * - for each pull request, its head commit's check runs and statuses, and for their own, the workflow runs that failed on it.
 *
 * Every read is conditional, so what GitHub says has not changed costs none of the token's
 * rate limit. Nothing is installed on the organization and no webhook is used. A guest token
 * reads no releases, default branches or merges, because they are not about the person, and a
 * pull request's review decision is not on the REST API, so it reads as null.
 */
export class GithubGuestActivityFeed implements GuestActivityFeed {
  private readonly reads: GithubConditionalReads;
  private readonly reviews: GuestReviewReader;

  constructor(props: z.input<typeof githubGuestActivityFeedPropsSchema>) {
    this.reads = githubGuestActivityFeedPropsSchema.parse(props).reads;
    this.reviews = new GithubGuestReviewReader({ reads: this.reads });
  }

  async read(query: GuestActivityQuery): Promise<GuestActivity> {
    const viewer = await this.get({
      query,
      route: 'GET /user',
      schema: githubGuestUserSchema,
    });
    const review = await this.search({
      query,
      terms: 'is:pr is:open review-requested:@me',
    });
    const authored = await this.search({
      query,
      terms: 'is:pr is:open author:@me',
    });
    const assigned = await this.search({
      query,
      terms: 'is:issue is:open assignee:@me',
    });

    const reviewPulls = await this.pulls({ query, items: review.items });
    const authoredPulls = await this.pulls({
      query,
      items: authored.items,
      own: true,
    });
    const issues = await this.issues({ query, items: assigned.items });
    const repositories = [
      ...[...reviewPulls, ...authoredPulls].map(({ repository }) => repository),
      ...issues.repositories,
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
      failedRuns: authoredPulls.flatMap(({ runs }) => runs),
      defaultBranches: [],
      checks: authoredPulls.flatMap(({ pullRequest, checks }) =>
        GithubGuestCheckRecords.failingChecks({ pullRequest, checks }),
      ),
      assignedIssues: issues.issues,
      truncated: [review, authored, assigned].some(
        ({ totalCount, items }) => totalCount > items.length,
      ),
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
      const { checks, readable } = await this.checks({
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

  /** Check runs and commit statuses of a head commit. Fine-grained tokens have no Checks permission to grant, so check runs, which is where GitHub Actions reports, can be read only when GitHub lets the token. The checks are readable when the check runs read, or when both reads say GitHub has no such commit (404), which means it has none. Any refusal (403) is unreadable, never none, and so is a 404 on one read beside a refusal or a read on the other, since the commit exists and the token is being hidden from its checks. Statuses read beside an unreadable picture are not taken for the whole of it. Neither fails the poll. */
  private async checks(props: {
    query: GuestActivityQuery;
    fullName: string;
    sha: string;
  }): Promise<HeadChecks> {
    const [owner = '', repo = ''] = props.fullName.split('/');
    const parameters = { owner, repo, ref: props.sha, per_page: 100 };
    const [runs, statuses] = await Promise.all([
      this.reads.getOrRefusal({
        scope: props.query.connectionId,
        route: 'GET /repos/{owner}/{repo}/commits/{ref}/check-runs',
        parameters,
        token: props.query.token,
        schema: githubGuestCheckRunsSchema,
      }),
      this.reads.getOrRefusal({
        scope: props.query.connectionId,
        route: 'GET /repos/{owner}/{repo}/commits/{ref}/status',
        parameters,
        token: props.query.token,
        schema: githubGuestCommitStatusSchema,
      }),
    ]);
    return {
      checks: [
        ...(runs.outcome === 'read' ? runs.data : []),
        ...(statuses.outcome === 'read' ? statuses.data : []),
      ],
      readable:
        runs.outcome === 'read' ||
        (runs.outcome === 'absent' && statuses.outcome === 'absent'),
    };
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
