import type {
  GithubFeedDefaultBranch,
  GithubFeedIssue,
  GithubFeedMyPullRequest,
  GithubFeedPullRequest,
  GithubFeedRelease,
  GithubFeedRun,
  GithubFeedUnreadableRepository,
} from '#src/github-feed/contracts/github-feed.ts';
import type {
  GithubCheckRecord,
  GithubIssueRecord,
  GithubPullRequestRecord,
  GithubRecords,
  GithubReleaseRecord,
  GithubRepositoryRecord,
} from '#src/github-feed/contracts/github-records.ts';
import type { ConnectionRecords } from '#src/github-feed/repositories/github-records/github-record-reader.ts';
import type { WatchedCheckPolicy } from '#src/github-feed/services/watched-checks/watched-check-policy.ts';
import { WatchedStateRollup } from '#src/github-feed/services/watched-checks/watched-state-rollup.ts';

/** One connection's rows as feed items, each with its repository and its link on GitHub. */
export class FeedView {
  private readonly connectionId: string;
  private readonly records: GithubRecords;
  private readonly repositories: ReadonlyMap<string, GithubRepositoryRecord>;
  private readonly policy: WatchedCheckPolicy;
  private readonly reviewBots: ReadonlySet<string>;

  constructor(props: {
    connection: ConnectionRecords;
    policy: WatchedCheckPolicy;
    reviewBots: readonly string[];
  }) {
    this.policy = props.policy;
    this.reviewBots = new Set(props.reviewBots);
    this.connectionId = props.connection.connectionId;
    this.records = props.connection.records;
    this.repositories = new Map(
      this.records.repositories.map((repository) => [
        repository.nodeId,
        repository,
      ]),
    );
  }

  pullRequest(record: GithubPullRequestRecord): GithubFeedPullRequest {
    const checks = this.records.checkRollups.find(
      (rollup) =>
        rollup.pullRequestNodeId === record.nodeId &&
        rollup.headSha === record.headSha,
    );
    const botReview = this.botReview(record);
    return {
      ...this.item(record),
      updatedAt: record.updatedAt,
      mergedAt: record.mergedAt,
      createdAt: record.createdAt,
      number: record.number,
      title: record.title,
      author: record.author,
      authorAvatarUrl: record.authorAvatarUrl,
      authorIsBot: FeedView.isFromBot(record),
      state: record.state,
      draft: record.draft,
      mergeable: record.mergeable,
      mergeState: record.mergeState,
      reviewDecision: record.reviewDecision,
      headSha: record.headSha,
      closingIssues: record.closingIssues,
      requestedReviewers: this.records.reviewRequests
        .filter((request) => request.pullRequestNodeId === record.nodeId)
        .map((request) => ({
          kind: request.reviewerKind,
          name: request.reviewer,
        })),
      checksUnreadable: record.checksUnreadable,
      checks:
        checks === undefined
          ? null
          : {
              state: checks.state,
              success: checks.successCount,
              failure: checks.failureCount,
              pending: checks.pendingCount,
            },
      size: FeedView.size(record),
      botReview,
    };
  }

  myPullRequest(record: GithubPullRequestRecord): GithubFeedMyPullRequest {
    const checks = this.records.checks.filter(
      (check) =>
        check.subjectNodeId === record.nodeId &&
        check.headSha === record.headSha,
    );
    const rollup = this.records.checkRollups.find(
      (candidate) =>
        candidate.pullRequestNodeId === record.nodeId &&
        candidate.headSha === record.headSha,
    );
    return {
      ...this.pullRequest(record),
      headRef: record.headRef,
      failingChecks: checks
        .filter(({ state }) => state === 'failure')
        .map(({ name, kind, app, url, jobId, description }) => ({
          name,
          kind,
          app,
          url,
          jobId,
          description: description ?? null,
        })),
      checkCount:
        rollup === undefined
          ? 0
          : rollup.successCount + rollup.failureCount + rollup.pendingCount,
    };
  }

  /** Every default branch whose head was read, with the checks of that head and how its watched checks add up. */
  defaultBranches(): GithubFeedDefaultBranch[] {
    return this.records.repositories.flatMap((repository) => {
      const { defaultBranch, defaultBranchHeadSha: headSha } = repository;
      if (defaultBranch === null || headSha === null) {
        return [];
      }
      const checks = this.records.checks
        .filter(
          (check) =>
            check.subjectKind === 'default_branch' &&
            check.subjectNodeId === repository.nodeId &&
            check.headSha === headSha,
        )
        .toSorted(FeedView.failingFirst)
        .map((check) => {
          const watchSource = this.policy.watchSource({
            repository: repository.fullName,
            checkName: check.name,
          });
          return {
            name: check.name,
            kind: check.kind,
            app: check.app,
            state: check.state,
            url: check.url,
            jobId: check.jobId,
            description: check.description ?? null,
            failingSince: check.failingSince,
            watched: watchSource !== null,
            watchSource,
          };
        });

      return [
        {
          repository: { fullName: repository.fullName, url: repository.url },
          connectionIds: [this.connectionId],
          branch: defaultBranch,
          headSha,
          state: repository.defaultBranchState,
          watchedState: WatchedStateRollup.of(
            checks,
            repository.defaultBranchState !== null &&
              !repository.defaultBranchChecksTruncated,
          ),
          checksTruncated: repository.defaultBranchChecksTruncated,
          checks,
        },
      ];
    });
  }

  /** Every repository the connection's token could not read the default branch or checks of, with why. */
  unreadableRepositories(): GithubFeedUnreadableRepository[] {
    return this.records.repositories.flatMap((repository) =>
      repository.defaultBranchUnreadableReason === null
        ? []
        : [
            {
              repository: {
                fullName: repository.fullName,
                url: repository.url,
              },
              connectionIds: [this.connectionId],
              reason: repository.defaultBranchUnreadableReason,
            },
          ],
    );
  }

  run(record: GithubRecords['workflowRuns'][number]): GithubFeedRun {
    return {
      ...this.item(record),
      updatedAt: record.updatedAt,
      workflowName: record.workflowName,
      runNumber: record.runNumber,
      branch: record.branch,
      headSha: record.headSha,
      event: record.event,
      conclusion: record.conclusion,
      pullRequestId: record.pullRequestNodeId,
    };
  }

  issue(record: GithubIssueRecord): GithubFeedIssue {
    return {
      ...this.item(record),
      updatedAt: record.updatedAt,
      number: record.number,
      title: record.title,
      author: record.author,
      authorAvatarUrl: record.authorAvatarUrl,
      assignees: this.records.assignments
        .filter(
          (assignment) =>
            assignment.subjectNodeId === record.nodeId &&
            assignment.role === 'assignee',
        )
        .map((assignment) => assignment.login),
    };
  }

  release(record: GithubReleaseRecord): GithubFeedRelease {
    return {
      ...this.item(record),
      tagName: record.tagName,
      name: record.name,
      author: record.author,
      authorAvatarUrl: record.authorAvatarUrl,
      prerelease: record.prerelease,
      publishedAt: record.publishedAt,
    };
  }

  /** The latest review by a listed bot on the current head, else the latest on an older head, else none. */
  private botReview(
    record: GithubPullRequestRecord,
  ): GithubFeedPullRequest['botReview'] {
    const [latest] = this.records.reviewBotReviews
      .filter(
        (review) =>
          review.pullRequestNodeId === record.nodeId &&
          this.reviewBots.has(review.reviewerLogin),
      )
      .map((review) => ({
        state: review.state,
        submittedAt: review.submittedAt,
        current: review.headSha === record.headSha,
      }))
      .toSorted(
        (left, right) =>
          Number(right.current) - Number(left.current) ||
          Date.parse(right.submittedAt) - Date.parse(left.submittedAt),
      );
    return latest ?? null;
  }

  /** A repository that went missing from a read still shows, by the URL's own path. */
  private item(record: {
    nodeId: string;
    repositoryNodeId: string;
    url: string;
  }) {
    const repository = this.repositories.get(record.repositoryNodeId);
    const [, owner = '', name = ''] = new URL(record.url).pathname.split('/');
    return {
      id: record.nodeId,
      connectionId: this.connectionId,
      connectionIds: [this.connectionId],
      repository: {
        fullName: repository?.fullName ?? `${owner}/${name}`,
        url: repository?.url ?? `https://github.com/${owner}/${name}`,
      },
      url: record.url,
    };
  }

  private static size(
    record: GithubPullRequestRecord,
  ): GithubFeedPullRequest['size'] {
    const { additions, deletions, changedFiles } = record;
    return additions === null || deletions === null || changedFiles === null
      ? null
      : { additions, deletions, changedFiles };
  }

  /** The stored flag, or a `[bot]` login for a row read before the flag existed, so every feed consumer reads `authorIsBot` alone. */
  private static isFromBot(record: GithubPullRequestRecord): boolean {
    return record.authorIsBot || (record.author ?? '').endsWith('[bot]');
  }

  private static failingFirst(
    left: GithubCheckRecord,
    right: GithubCheckRecord,
  ): number {
    const failing = (check: GithubCheckRecord) =>
      check.state === 'failure' ? 0 : 1;
    return (
      failing(left) - failing(right) || left.name.localeCompare(right.name)
    );
  }
}
