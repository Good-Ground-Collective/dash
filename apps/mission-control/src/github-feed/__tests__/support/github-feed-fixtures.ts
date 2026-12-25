import type {
  Activity,
  ActivityFeed,
  ActivityPullRequest,
  ActivityQuery,
  ActivityRelease,
} from '@dash/integrations-core';

import type { GithubFeed } from '#src/github-feed/contracts/github-feed.ts';
import type { GithubSyncTarget } from '#src/github-feed/contracts/github-source.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

export const adaId = '00000000-0000-4000-8000-00000000000a';
export const graceId = '00000000-0000-4000-8000-00000000000b';
export const ownedId = '10000000-0000-4000-8000-000000000001';
export const guestId = '10000000-0000-4000-8000-000000000002';
/** The workspace Grace owns. Ada owns the founding one, where the fixture connections are. */
export const graceWorkspaceId = '00000000-0000-4000-8000-0000000000b0';
export const fixedNow = new Date('2026-11-26T12:00:00Z');

/** A provider activity feed that answers with a set activity, or fails, and records each query. A read waits for `held` when it is set. */
export class FakeActivityFeed implements ActivityFeed {
  readonly queries: ActivityQuery[] = [];
  activity: Activity = GithubFeedFixtures.activity();
  failure: Error | null = null;
  held: Promise<void> | null = null;

  async read(query: ActivityQuery): Promise<Activity> {
    this.queries.push(query);
    const { activity, failure, held } = this;
    await held;
    if (failure !== null) {
      throw failure;
    }
    return activity;
  }
}

/** Where GitHub serves Grace's photo at the size the feed asks for. */
export const graceAvatarUrl =
  'https://avatars.githubusercontent.com/u/2?v=4&s=40';
const adaAvatarUrl = 'https://avatars.githubusercontent.com/u/1?v=4&s=40';

/** Ada's GitHub work in the acme organisation, as a provider reports it. */
export class GithubFeedFixtures {
  static target(overrides: Partial<GithubSyncTarget> = {}): GithubSyncTarget {
    return {
      connectionId: ownedId,
      kind: 'owned',
      installationId: '42',
      account: { login: 'acme', kind: 'organization' },
      connectedBy: adaId,
      workspaceId: foundingWorkspaceId,
      suspended: false,
      rateLimitedUntil: null,
      failingRepositories: [],
      ...overrides,
    };
  }

  static pullRequest(
    overrides: Partial<ActivityPullRequest> = {},
  ): ActivityPullRequest {
    const number = overrides.number ?? 1;
    return {
      provider: 'github',
      externalId: `PR_${number}`,
      url: `https://github.com/acme/app/pull/${number}`,
      repositoryId: 'R_app',
      number,
      title: `Change ${number}`,
      author: 'grace',
      authorAvatarUrl: graceAvatarUrl,
      authorIsBot: false,
      state: 'open',
      draft: false,
      mergeable: 'mergeable',
      mergeState: 'clean',
      reviewDecision: 'review_required',
      headRef: `feature-${number}`,
      headSha: `sha${number}`,
      requestedReviewers: [
        { kind: 'user', name: 'ada' },
        { kind: 'team', name: 'platform' },
      ],
      checks: { state: 'failure', success: 3, failure: 1, pending: 0 },
      checksUnreadable: false,
      size: null,
      latestReviews: [],
      closingIssues: [],
      mergedAt: null,
      createdAt: '2026-11-20T08:00:00Z',
      updatedAt: '2026-11-26T10:00:00Z',
      ...overrides,
    };
  }

  /** Ada's own pull request, merged at `mergedAt`. */
  static mergedPullRequest(props: {
    number: number;
    mergedAt: string;
    closingIssues?: ActivityPullRequest['closingIssues'];
  }): ActivityPullRequest {
    return GithubFeedFixtures.pullRequest({
      number: props.number,
      closingIssues: props.closingIssues ?? [],
      author: 'ada',
      authorAvatarUrl: adaAvatarUrl,
      state: 'merged',
      requestedReviewers: [],
      checks: null,
      mergedAt: props.mergedAt,
      updatedAt: props.mergedAt,
    });
  }

  static release(props: {
    id: string;
    publishedAt: string;
    createdAt?: string | null;
    repositoryId?: string;
  }): ActivityRelease {
    return {
      provider: 'github',
      externalId: `REL_${props.id}`,
      url: `https://github.com/acme/app/releases/tag/${props.id}`,
      repositoryId: props.repositoryId ?? 'R_app',
      tagName: props.id,
      name: `Release ${props.id}`,
      author: 'grace',
      authorAvatarUrl: graceAvatarUrl,
      prerelease: false,
      createdAt:
        props.createdAt === undefined ? props.publishedAt : props.createdAt,
      publishedAt: props.publishedAt,
    };
  }

  /** The default branch of `acme/app` with its head's checks, and a failing check on the head of pull request 2. */
  static checkReads(): Pick<Activity, 'defaultBranches' | 'checks'> {
    return {
      defaultBranches: [
        {
          repositoryId: 'R_app',
          branch: 'main',
          headSha: 'main-head',
          state: 'failure',
          checksTruncated: false,
          passedWorkflows: [],
        },
      ],
      checks: [
        {
          subjectKind: 'default_branch',
          subjectId: 'R_app',
          headSha: 'main-head',
          name: 'build',
          kind: 'check_run',
          app: 'github-actions',
          state: 'failure',
          url: 'https://github.com/acme/app/runs/1',
          workflowRunId: 9,
          jobId: 11,
        },
        {
          subjectKind: 'default_branch',
          subjectId: 'R_app',
          headSha: 'main-head',
          name: 'codecov/patch',
          description: 'Coverage fell below the target',
          kind: 'status',
          app: null,
          state: 'success',
          url: null,
          workflowRunId: null,
          jobId: null,
        },
        {
          subjectKind: 'pull_request',
          subjectId: 'PR_2',
          headSha: 'sha2',
          name: 'lint',
          description: 'Lint failed',
          kind: 'check_run',
          app: 'github-actions',
          state: 'failure',
          url: 'https://github.com/acme/app/runs/2',
          workflowRunId: 10,
          jobId: 12,
        },
      ],
    };
  }

  /** `activity()` where the review bot, as REST spells its login, approved pull request 1 on `sha1`, a pull request of 12 added and 3 deleted lines in 2 files. */
  static reviewedActivity(): Activity {
    const activity = GithubFeedFixtures.activity();
    return {
      ...activity,
      reviewRequests: [
        GithubFeedFixtures.pullRequest({
          number: 1,
          size: { additions: 12, deletions: 3, changedFiles: 2 },
          latestReviews: [
            {
              login: 'ggc-flight-rules-review[bot]',
              bot: true,
              state: 'APPROVED',
              commitSha: 'sha1',
              submittedAt: '2026-11-26T11:00:00Z',
            },
          ],
        }),
      ],
    };
  }

  static activity(): Activity {
    return {
      repositories: [
        {
          provider: 'github',
          externalId: 'R_app',
          url: 'https://github.com/acme/app',
          fullName: 'acme/app',
          defaultBranch: 'main',
          archived: false,
        },
      ],
      reviewRequests: [GithubFeedFixtures.pullRequest({ number: 1 })],
      authoredPullRequests: [
        GithubFeedFixtures.pullRequest({
          number: 2,
          author: 'Ada',
          requestedReviewers: [],
          checks: null,
          updatedAt: '2026-11-26T11:00:00Z',
        }),
      ],
      mergedPullRequests: [],
      releases: [],
      releaseReads: [],
      failedRuns: [
        {
          provider: 'github',
          externalId: 'WFR_9',
          url: 'https://github.com/acme/app/actions/runs/9',
          repositoryId: 'R_app',
          pullRequestId: null,
          workflowName: 'ci',
          runNumber: 9,
          branch: 'main',
          headSha: 'main-head',
          event: 'push',
          conclusion: 'failure',
          updatedAt: '2026-11-26T09:00:00Z',
        },
      ],
      ...GithubFeedFixtures.checkReads(),
      assignedIssues: [
        {
          provider: 'github',
          externalId: 'I_5',
          url: 'https://github.com/acme/app/issues/5',
          repositoryId: 'R_app',
          number: 5,
          title: 'Broken build badge',
          author: null,
          authorAvatarUrl: null,
          assignees: ['ada', 'grace'],
          updatedAt: '2026-11-25T12:00:00Z',
        },
      ],
      truncated: false,
    };
  }

  /** The feed's items with their connection blanked, to compare what each kind of connection produced. */
  static comparable(feed: GithubFeed | undefined) {
    const item = <T extends { connectionIds: string[] }>(value: T) => ({
      ...value,
      connectionId: 'any',
      connectionIds: ['any'],
    });
    return {
      reviewRequests: feed?.reviewRequests.map(item),
      myPullRequests: feed?.myPullRequests.map(item),
      recentMerges: feed?.recentMerges.map(item),
      releases: feed?.releases.map(item),
      failedRuns: feed?.failedRuns.map(item),
      defaultBranches: feed?.defaultBranches.map((branch) => ({
        ...branch,
        connectionIds: ['any'],
      })),
      assignedIssues: feed?.assignedIssues.map(item),
    };
  }
}
