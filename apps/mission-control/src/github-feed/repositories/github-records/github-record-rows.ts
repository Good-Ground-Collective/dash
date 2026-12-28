import type {
  GithubAssignmentRecord,
  GithubCheckRecord,
  GithubCheckRollupRecord,
  GithubIssueRecord,
  GithubPullRequestRecord,
  GithubReleaseRecord,
  GithubRepositoryRecord,
  GithubReviewBotReviewRecord,
  GithubReviewRequestRecord,
  GithubWorkflowRunRecord,
} from '#src/github-feed/contracts/github-records.ts';
import type {
  githubCheckRollupTable,
  githubCheckTable,
  githubWorkflowRunTable,
} from '#src/github-feed/repositories/github-records/github-check-records-table.ts';
import type {
  githubAssignmentTable,
  githubIssueTable,
  githubPullRequestTable,
  githubReleaseTable,
  githubRepoTable,
  githubReviewBotReviewTable,
  githubReviewRequestTable,
} from '#src/github-feed/repositories/github-records/github-records-table.ts';

/** Stored rows read back as records, without the connection and read stamp the tables add. */
export class GithubRecordRows {
  static repository(
    row: typeof githubRepoTable.$inferSelect,
  ): GithubRepositoryRecord {
    return {
      nodeId: row.nodeId,
      fullName: row.fullName,
      url: row.url,
      defaultBranch: row.defaultBranch,
      defaultBranchHeadSha: row.defaultBranchHeadSha,
      defaultBranchState: row.defaultBranchState,
      defaultBranchChecksTruncated: row.defaultBranchChecksTruncated,
      defaultBranchUnreadableReason: row.defaultBranchUnreadableReason,
      archived: row.archived,
    };
  }

  static pullRequest(
    row: typeof githubPullRequestTable.$inferSelect,
  ): GithubPullRequestRecord {
    return {
      nodeId: row.nodeId,
      repositoryNodeId: row.repositoryNodeId,
      number: row.number,
      title: row.title,
      url: row.url,
      state: row.state,
      draft: row.draft,
      mergeable: row.mergeable,
      mergeState: row.mergeState,
      reviewDecision: row.reviewDecision,
      author: row.author,
      authorAvatarUrl: row.authorAvatarUrl,
      authorIsBot: row.authorIsBot,
      headRef: row.headRef,
      headSha: row.headSha,
      checksUnreadable: row.checksUnreadable,
      additions: row.additions,
      deletions: row.deletions,
      changedFiles: row.changedFiles,
      closingIssues: row.closingIssues,
      mergedAt: row.mergedAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  static release(
    row: typeof githubReleaseTable.$inferSelect,
  ): GithubReleaseRecord {
    return {
      nodeId: row.nodeId,
      repositoryNodeId: row.repositoryNodeId,
      tagName: row.tagName,
      name: row.name,
      url: row.url,
      author: row.author,
      authorAvatarUrl: row.authorAvatarUrl,
      prerelease: row.prerelease,
      createdAt: row.createdAt?.toISOString() ?? null,
      publishedAt: row.publishedAt.toISOString(),
    };
  }

  static reviewRequest(
    row: typeof githubReviewRequestTable.$inferSelect,
  ): GithubReviewRequestRecord {
    return {
      pullRequestNodeId: row.pullRequestNodeId,
      reviewerKind: row.reviewerKind,
      reviewer: row.reviewer,
    };
  }

  static checkRollup(
    row: typeof githubCheckRollupTable.$inferSelect,
  ): GithubCheckRollupRecord {
    return {
      pullRequestNodeId: row.pullRequestNodeId,
      headSha: row.headSha,
      state: row.state,
      successCount: row.successCount,
      failureCount: row.failureCount,
      pendingCount: row.pendingCount,
    };
  }

  static reviewBotReview(
    row: typeof githubReviewBotReviewTable.$inferSelect,
  ): GithubReviewBotReviewRecord {
    return {
      pullRequestNodeId: row.pullRequestNodeId,
      reviewerLogin: row.reviewerLogin,
      headSha: row.headSha,
      state: row.state,
      submittedAt: row.submittedAt.toISOString(),
    };
  }

  static check(row: typeof githubCheckTable.$inferSelect): GithubCheckRecord {
    return {
      subjectNodeId: row.subjectNodeId,
      subjectKind: row.subjectKind,
      name: row.name,
      headSha: row.headSha,
      kind: row.kind,
      app: row.app,
      state: row.state,
      url: row.url,
      workflowRunId: row.workflowRunId,
      jobId: row.jobId,
      description: row.description,
      failingSince: row.failingSince?.toISOString() ?? null,
    };
  }

  static workflowRun(
    row: typeof githubWorkflowRunTable.$inferSelect,
  ): GithubWorkflowRunRecord {
    return {
      nodeId: row.nodeId,
      repositoryNodeId: row.repositoryNodeId,
      pullRequestNodeId: row.pullRequestNodeId,
      workflowName: row.workflowName,
      runNumber: row.runNumber,
      branch: row.branch,
      headSha: row.headSha,
      event: row.event,
      conclusion: row.conclusion,
      url: row.url,
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  static issue(row: typeof githubIssueTable.$inferSelect): GithubIssueRecord {
    return {
      nodeId: row.nodeId,
      repositoryNodeId: row.repositoryNodeId,
      number: row.number,
      title: row.title,
      url: row.url,
      author: row.author,
      authorAvatarUrl: row.authorAvatarUrl,
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  static assignment(
    row: typeof githubAssignmentTable.$inferSelect,
  ): GithubAssignmentRecord {
    return {
      subjectNodeId: row.subjectNodeId,
      subjectKind: row.subjectKind,
      login: row.login,
      role: row.role,
    };
  }
}
