import type {
  Activity,
  ActivityCheck,
  ActivityPullRequest,
  ActivityRelease,
} from '@dash/integrations-core';

import type {
  GithubAssignmentRecord,
  GithubCheckRecord,
  GithubCheckRollupRecord,
  GithubIssueRecord,
  GithubPullRequestRecord,
  GithubRecords,
  GithubReleaseRead,
  GithubReleaseRecord,
  GithubReviewRequestRecord,
  GithubWorkflowRunRecord,
} from '#src/github-feed/contracts/github-records.ts';
import type { PassedWorkflow } from '#src/github-feed/contracts/major-break.ts';
import { ReviewBotReviews } from '#src/github-feed/services/review-bot-reviews/review-bot-reviews.ts';

const checkSeverity = {
  success: 0,
  skipped: 1,
  neutral: 2,
  pending: 3,
  failure: 4,
} as const satisfies Record<GithubCheckRecord['state'], number>;

/**
 * A provider's activity read as the rows the GitHub tables keep. Duplicates collapse on
 * their keys, so one read never writes the same row twice. A review request found by the
 * viewer's search is assigned to the viewer even when it reached them through a team.
 */
export class ActivityRecords {
  static from(props: {
    activity: Activity;
    viewerLogin: string;
  }): GithubRecords {
    const { activity, viewerLogin } = props;
    const pullRequests = ActivityRecords.unique(
      [
        ...activity.reviewRequests,
        ...activity.authoredPullRequests,
        ...activity.mergedPullRequests,
      ],
      (pullRequest) => pullRequest.externalId,
    );

    const branches = new Map(
      activity.defaultBranches.map((branch) => [branch.repositoryId, branch]),
    );

    return {
      repositories: ActivityRecords.unique(
        activity.repositories.map((repository) => ({
          nodeId: repository.externalId,
          fullName: repository.fullName,
          url: repository.url,
          defaultBranch: repository.defaultBranch,
          defaultBranchHeadSha:
            branches.get(repository.externalId)?.headSha ?? null,
          defaultBranchState:
            branches.get(repository.externalId)?.state ?? null,
          defaultBranchChecksTruncated:
            branches.get(repository.externalId)?.checksTruncated ?? false,
          defaultBranchUnreadableReason: repository.unreadableReason ?? null,
          archived: repository.archived,
        })),
        (repository) => repository.nodeId,
      ),
      pullRequests: pullRequests.map((pullRequest) =>
        ActivityRecords.pullRequest(pullRequest),
      ),
      releases: ActivityRecords.unique(
        activity.releases.map((release) => ActivityRecords.release(release)),
        (release) => release.nodeId,
      ),
      reviewRequests: ActivityRecords.unique(
        pullRequests.flatMap((pullRequest) =>
          ActivityRecords.reviewRequests(pullRequest),
        ),
        (request) =>
          `${request.pullRequestNodeId}:${request.reviewerKind}:${request.reviewer}`,
      ),
      checkRollups: pullRequests.flatMap((pullRequest) =>
        ActivityRecords.checkRollup(pullRequest),
      ),
      reviewBotReviews: pullRequests.flatMap((pullRequest) =>
        ReviewBotReviews.of({ pullRequest }),
      ),
      checks: ActivityRecords.checks(activity),
      workflowRuns: ActivityRecords.workflowRuns(activity),
      issues: ActivityRecords.issues(activity),
      assignments: ActivityRecords.assignments({ activity, viewerLogin }),
    };
  }

  static releaseReads(activity: Activity): GithubReleaseRead[] {
    return ActivityRecords.unique(
      activity.releaseReads.map((read) => ({
        repositoryNodeId: read.repositoryId,
        exhaustive: read.exhaustive,
        returnedIds: read.returnedIds,
        oldestCreatedAt:
          read.oldestCreatedAt === null
            ? null
            : new Date(read.oldestCreatedAt).toISOString(),
      })),
      (read) => read.repositoryNodeId,
    );
  }

  /** The workflows whose run passed on the head of a default branch the read saw. */
  static passedWorkflows(activity: Activity): PassedWorkflow[] {
    return activity.defaultBranches.flatMap((branch) =>
      branch.passedWorkflows.map((workflowName) => ({
        repositoryNodeId: branch.repositoryId,
        workflowName,
      })),
    );
  }

  private static assignments(props: {
    activity: Activity;
    viewerLogin: string;
  }): GithubAssignmentRecord[] {
    const { activity, viewerLogin } = props;
    const requested = activity.reviewRequests.map(
      (pullRequest): GithubAssignmentRecord => ({
        subjectNodeId: pullRequest.externalId,
        subjectKind: 'pull_request',
        login: viewerLogin,
        role: 'review_requested',
      }),
    );
    const assigned = activity.assignedIssues.flatMap((issue) =>
      issue.assignees.map((login): GithubAssignmentRecord => ({
        subjectNodeId: issue.externalId,
        subjectKind: 'issue',
        login,
        role: 'assignee',
      })),
    );
    return ActivityRecords.unique(
      [...requested, ...assigned],
      (assignment) =>
        `${assignment.subjectNodeId}:${assignment.login}:${assignment.role}`,
    );
  }

  /** A check name read twice on one subject keeps its worst state, whatever the order, with that check's own kind, app, url and job. */
  private static checks(activity: Activity): GithubCheckRecord[] {
    const worst = new Map<string, GithubCheckRecord>();
    for (const record of activity.checks.map(
      (check: ActivityCheck): GithubCheckRecord => ({
        subjectNodeId: check.subjectId,
        subjectKind: check.subjectKind,
        name: check.name,
        headSha: check.headSha,
        kind: check.kind,
        app: check.app,
        state: check.state,
        url: check.url,
        workflowRunId: check.workflowRunId,
        jobId: check.jobId,
        description: check.description ?? null,
        failingSince: null,
      }),
    )) {
      const key = `${record.subjectNodeId}:${record.name}`;
      const kept = worst.get(key);
      if (
        kept === undefined ||
        checkSeverity[record.state] > checkSeverity[kept.state]
      ) {
        worst.set(key, record);
      }
    }
    return [...worst.values()];
  }

  private static workflowRuns(activity: Activity): GithubWorkflowRunRecord[] {
    return ActivityRecords.unique(
      activity.failedRuns.map((run) => ({
        nodeId: run.externalId,
        repositoryNodeId: run.repositoryId,
        pullRequestNodeId: run.pullRequestId,
        workflowName: run.workflowName,
        runNumber: run.runNumber,
        branch: run.branch,
        headSha: run.headSha,
        event: run.event,
        conclusion: run.conclusion,
        url: run.url,
        updatedAt: new Date(run.updatedAt).toISOString(),
      })),
      (run) => run.nodeId,
    );
  }

  private static issues(activity: Activity): GithubIssueRecord[] {
    return ActivityRecords.unique(
      activity.assignedIssues.map((issue) => ({
        nodeId: issue.externalId,
        repositoryNodeId: issue.repositoryId,
        number: issue.number,
        title: issue.title,
        url: issue.url,
        author: issue.author,
        authorAvatarUrl: issue.authorAvatarUrl,
        updatedAt: new Date(issue.updatedAt).toISOString(),
      })),
      (issue) => issue.nodeId,
    );
  }

  private static pullRequest(
    pullRequest: ActivityPullRequest,
  ): GithubPullRequestRecord {
    return {
      nodeId: pullRequest.externalId,
      repositoryNodeId: pullRequest.repositoryId,
      number: pullRequest.number,
      title: pullRequest.title,
      url: pullRequest.url,
      state: pullRequest.state,
      draft: pullRequest.draft,
      mergeable: pullRequest.mergeable,
      mergeState: pullRequest.mergeState,
      reviewDecision: pullRequest.reviewDecision,
      author: pullRequest.author,
      authorAvatarUrl: pullRequest.authorAvatarUrl,
      authorIsBot: pullRequest.authorIsBot,
      headRef: pullRequest.headRef,
      headSha: pullRequest.headSha,
      checksUnreadable: pullRequest.checksUnreadable,
      additions: pullRequest.size?.additions ?? null,
      deletions: pullRequest.size?.deletions ?? null,
      changedFiles: pullRequest.size?.changedFiles ?? null,
      closingIssues: pullRequest.closingIssues,
      mergedAt:
        pullRequest.mergedAt === null
          ? null
          : new Date(pullRequest.mergedAt).toISOString(),
      createdAt: new Date(pullRequest.createdAt).toISOString(),
      updatedAt: new Date(pullRequest.updatedAt).toISOString(),
    };
  }

  private static release(release: ActivityRelease): GithubReleaseRecord {
    return {
      nodeId: release.externalId,
      repositoryNodeId: release.repositoryId,
      tagName: release.tagName,
      name: release.name,
      url: release.url,
      author: release.author,
      authorAvatarUrl: release.authorAvatarUrl,
      prerelease: release.prerelease,
      createdAt:
        release.createdAt === null
          ? null
          : new Date(release.createdAt).toISOString(),
      publishedAt: new Date(release.publishedAt).toISOString(),
    };
  }

  private static reviewRequests(
    pullRequest: ActivityPullRequest,
  ): GithubReviewRequestRecord[] {
    return pullRequest.requestedReviewers.map((reviewer) => ({
      pullRequestNodeId: pullRequest.externalId,
      reviewerKind: reviewer.kind,
      reviewer: reviewer.name,
    }));
  }

  private static checkRollup(
    pullRequest: ActivityPullRequest,
  ): GithubCheckRollupRecord[] {
    const { checks } = pullRequest;
    return checks === null
      ? []
      : [
          {
            pullRequestNodeId: pullRequest.externalId,
            headSha: pullRequest.headSha,
            state: checks.state,
            successCount: checks.success,
            failureCount: checks.failure,
            pendingCount: checks.pending,
          },
        ];
  }

  private static unique<T>(items: readonly T[], key: (item: T) => string): T[] {
    return [...new Map(items.map((item) => [key(item), item])).values()];
  }
}
