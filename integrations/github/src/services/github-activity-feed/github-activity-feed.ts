import {
  type Activity,
  type ActivityCheck,
  type ActivityDefaultBranch,
  type ActivityFeed,
  type ActivityQuery,
  activityQuerySchema,
  type ActivityRepository,
  type ActivityRun,
  type ReadBudgetReport,
  TrackerRateLimitedError,
} from '@dash/integrations-core';
import { z } from 'zod';

import { githubActivityQueries } from '#src/contracts/github-activity-queries.ts';
import { GithubActivityRecords } from '#src/contracts/github-activity-records.ts';
import { githubDefaultBranchNodeSchema } from '#src/contracts/github-activity-response.ts';
import { githubRateLimitDataSchema } from '#src/contracts/github-rate-limit/github-rate-limit.ts';
import { githubAppConfigSchema } from '#src/contracts/github-app-config.ts';
import { GithubRepositoryBatches } from '#src/contracts/github-repository-batches.ts';
import type { GithubRequest } from '#src/contracts/github-request.ts';
import { GithubRateLimitedError } from '#src/errors.ts';
import { GithubActiveRepositories } from '#src/services/github-activity-feed/github-active-repositories.ts';
import {
  GithubActivityReleases,
  type ReadReleases,
} from '#src/services/github-activity-feed/github-activity-releases.ts';
import {
  GithubActivitySearch,
  type SearchedActivity,
} from '#src/services/github-activity-feed/github-activity-search.ts';
import { GithubBranchCandidates } from '#src/services/github-activity-feed/github-branch-candidates.ts';
import { GithubReadBudget } from '#src/services/github-task-tracker/github-read-budget.ts';
import {
  AppGithubInstallationRepositories,
  type GithubInstallationRepositories,
} from '#src/services/github-installation-repositories/github-installation-repositories.ts';
import {
  AppGithubGraphql,
  type GithubGraphql,
  type GraphqlCall,
} from '#src/services/github-graphql/github-graphql.ts';

const toleratedRepositoryErrors = new Set(['NOT_FOUND', 'FORBIDDEN']);

interface DefaultBranches {
  repositories: ActivityRepository[];
  runs: ActivityRun[];
  branches: ActivityDefaultBranch[];
  checks: ActivityCheck[];
}

const loginSchema = z
  .string()
  .regex(/^[A-Za-z\d](?:[A-Za-z\d-]{0,38})$/u, 'Expected a GitHub login');

const githubActivityFeedPropsSchema = githubAppConfigSchema
  .pick({ appId: true, privateKey: true })
  .extend({
    request: z.custom<GithubRequest>((value) => value instanceof Function),
  });

const githubActivityQuerySchema = activityQuerySchema.extend({
  account: z.object({
    login: loginSchema,
    kind: z.enum(['organization', 'user']),
  }),
  viewerLogin: loginSchema,
});

/**
 * A person's work in one installation, read with an installation token: four issue
 * searches share each GraphQL request, the installation's repository list says which
 * repositories were pushed to recently, and default branches and recent releases are read
 * in separate batches of ten repository aliases. Every request is sequential. Pages and
 * repositories are capped, so one read costs at most two installation token requests, one
 * for GraphQL and one for the repository list, each cached by `@octokit/auth-app`, and
 * 33 GitHub requests: three search pages, ten repository list pages, ten default branch
 * batches and ten release batches. Watched repositories and those whose default branch
 * was failing at the last read are read whatever their activity, ahead of the rest. Reads
 * of repositories beyond the first 100 in that order, or of an unfinished search or
 * repository list, make the activity `truncated`; other dormant repositories never do.
 *
 * Every GraphQL answer carries GitHub's `rateLimit`, which the installation shares with the
 * task tracker. A read stops with `TrackerRateLimitedError` when GitHub refuses it or leaves
 * too little of the installation's hour to send another query, and a finished read reports
 * what it spent and, when it left too little, when to read again.
 */
export class GithubActivityFeed implements ActivityFeed {
  private readonly graphql: GithubGraphql;
  private readonly installationRepositories: GithubInstallationRepositories;

  constructor(props: z.input<typeof githubActivityFeedPropsSchema>) {
    const parsed = githubActivityFeedPropsSchema.parse(props);
    this.graphql = new AppGithubGraphql(parsed);
    this.installationRepositories = new AppGithubInstallationRepositories(
      parsed,
    );
  }

  async read(query: ActivityQuery): Promise<Activity> {
    try {
      return await this.readInstallation(
        githubActivityQuerySchema.parse(query),
      );
    } catch (thrown) {
      if (thrown instanceof GithubRateLimitedError) {
        throw new TrackerRateLimitedError({
          provider: 'github',
          resetAt: thrown.resetAt,
          cause: thrown,
        });
      }
      throw thrown;
    }
  }

  private async readInstallation(
    parsed: z.output<typeof githubActivityQuerySchema>,
  ): Promise<Activity> {
    const budget = new GithubReadBudget();
    const graphql = GithubActivityFeed.metered({
      graphql: await this.graphql.forInstallation(parsed.installationId),
      budget,
    });
    const readPage = await this.installationRepositories.pagesFor(
      parsed.installationId,
    );

    const searched = await new GithubActivitySearch({ graphql }).run({
      viewerLogin: parsed.viewerLogin,
      account: parsed.account,
      mergedSince: GithubActivityFeed.searchDate(parsed.since),
    });
    const pushed = await new GithubActiveRepositories({ readPage }).read({
      activeSince: parsed.activeSince,
    });
    const candidates = GithubBranchCandidates.from({
      searched,
      pushed: pushed.repositories,
      watched: parsed.watchedRepositories,
      failing: parsed.failingRepositories,
    });
    const branches = await this.defaultBranches({
      graphql,
      fullNames: candidates.fullNames,
    });
    const releases = await new GithubActivityReleases({ graphql }).read({
      fullNames: candidates.fullNames,
      since: parsed.since,
    });

    return GithubActivityFeed.assemble({
      searched,
      branches,
      releases,
      truncated: searched.truncated || pushed.truncated || candidates.truncated,
      report: budget.report(),
    });
  }

  private async defaultBranches(props: {
    graphql: GraphqlCall;
    fullNames: readonly string[];
  }): Promise<DefaultBranches> {
    const repositories: ActivityRepository[] = [];
    const runs: ActivityRun[] = [];
    const branches: ActivityDefaultBranch[] = [];
    const checks: ActivityCheck[] = [];
    for (const batch of GithubRepositoryBatches.split(props.fullNames)) {
      const data = await props.graphql({
        query: githubActivityQueries.defaultBranches(batch.length),
        variables: GithubRepositoryBatches.variables(batch),
        tolerate: toleratedRepositoryErrors,
      });
      for (const index of batch.keys()) {
        const node = githubDefaultBranchNodeSchema.parse(
          data[`repository${index}`] ?? null,
        );
        if (node !== null) {
          const read = GithubActivityRecords.defaultBranch(node);
          repositories.push(read.repository);
          runs.push(...read.runs);
          checks.push(...read.checks);
          if (read.branch !== null) {
            branches.push(read.branch);
          }
        }
      }
    }
    return { repositories, runs, branches, checks };
  }

  /** Counts each query's points, and refuses to send one when the last answer left too little of the hour. */
  private static metered(props: {
    graphql: GraphqlCall;
    budget: GithubReadBudget;
  }): GraphqlCall {
    return async (call) => {
      props.budget.assertRoom();
      const data = await props.graphql(call);
      props.budget.record(githubRateLimitDataSchema.parse(data).rateLimit);
      return data;
    };
  }

  /** GitHub's search takes whole seconds in UTC. */
  private static searchDate(since: string): string {
    return new Date(since).toISOString().replace(/\.\d{3}Z$/u, 'Z');
  }

  private static assemble(props: {
    searched: SearchedActivity;
    branches: DefaultBranches;
    releases: ReadReleases;
    truncated: boolean;
    report: ReadBudgetReport;
  }): Activity {
    const { review, authored, assigned, merged } = props.searched;
    const repositories = new Map<string, ActivityRepository>();
    for (const repository of [
      ...[...review, ...authored, ...assigned, ...merged].map(
        (node) => node.repository,
      ),
      ...props.branches.repositories,
    ]) {
      repositories.set(repository.externalId, repository);
    }
    const runs = new Map<string, ActivityRun>();
    for (const run of [
      ...authored.flatMap((node) =>
        GithubActivityRecords.pullRequestRuns(node),
      ),
      ...props.branches.runs,
    ]) {
      runs.set(run.externalId, run);
    }

    return {
      repositories: [...repositories.values()],
      reviewRequests: review.map((node) =>
        GithubActivityRecords.pullRequest(node),
      ),
      authoredPullRequests: authored.map((node) =>
        GithubActivityRecords.pullRequest(node),
      ),
      mergedPullRequests: merged.map((node) =>
        GithubActivityRecords.pullRequest(node),
      ),
      releases: props.releases.releases,
      releaseReads: props.releases.releaseReads,
      failedRuns: [...runs.values()],
      defaultBranches: props.branches.branches,
      checks: [
        ...authored.flatMap((node) =>
          GithubActivityRecords.pullRequestFailingChecks(node),
        ),
        ...props.branches.checks,
      ],
      assignedIssues: assigned.map((node) => GithubActivityRecords.issue(node)),
      truncated: props.truncated,
      ...props.report,
    };
  }
}
