import { inArray } from 'drizzle-orm';

import {
  githubCheckRollupTable,
  githubCheckTable,
  githubWorkflowRunTable,
} from '#src/github-feed/repositories/github-records/github-check-records-table.ts';
import {
  githubAssignmentTable,
  githubIssueTable,
  githubPullRequestTable,
  githubReleaseTable,
  githubRepoTable,
  githubReviewBotReviewTable,
  githubReviewRequestTable,
} from '#src/github-feed/repositories/github-records/github-records-table.ts';
import type { DatabaseExecutor } from '#src/platform/services/database/database.ts';

/**
 * Every row the GitHub tables hold for some connections, read one table after another, since a
 * transaction runs on one database connection.
 */
export class StoredGithubRows {
  static async within(props: {
    executor: DatabaseExecutor;
    ids: readonly string[];
  }) {
    const pullRequestRows = await StoredGithubRows.pullRequestRows(props);
    const checkRows = await StoredGithubRows.checkRows(props);
    return { ...pullRequestRows, ...checkRows };
  }

  private static async pullRequestRows(props: {
    executor: DatabaseExecutor;
    ids: readonly string[];
  }) {
    const { executor } = props;
    const within = [...props.ids];
    const repositories = await executor
      .select()
      .from(githubRepoTable)
      .where(inArray(githubRepoTable.connectionId, within));
    const pullRequests = await executor
      .select()
      .from(githubPullRequestTable)
      .where(inArray(githubPullRequestTable.connectionId, within));
    const reviewRequests = await executor
      .select()
      .from(githubReviewRequestTable)
      .where(inArray(githubReviewRequestTable.connectionId, within));
    const reviewBotReviews = await executor
      .select()
      .from(githubReviewBotReviewTable)
      .where(inArray(githubReviewBotReviewTable.connectionId, within));
    return { repositories, pullRequests, reviewRequests, reviewBotReviews };
  }

  private static async checkRows(props: {
    executor: DatabaseExecutor;
    ids: readonly string[];
  }) {
    const { executor } = props;
    const within = [...props.ids];
    const releases = await executor
      .select()
      .from(githubReleaseTable)
      .where(inArray(githubReleaseTable.connectionId, within));
    const checkRollups = await executor
      .select()
      .from(githubCheckRollupTable)
      .where(inArray(githubCheckRollupTable.connectionId, within));
    const checks = await executor
      .select()
      .from(githubCheckTable)
      .where(inArray(githubCheckTable.connectionId, within));
    const workflowRuns = await executor
      .select()
      .from(githubWorkflowRunTable)
      .where(inArray(githubWorkflowRunTable.connectionId, within));
    const issues = await executor
      .select()
      .from(githubIssueTable)
      .where(inArray(githubIssueTable.connectionId, within));
    const assignments = await executor
      .select()
      .from(githubAssignmentTable)
      .where(inArray(githubAssignmentTable.connectionId, within));
    return {
      releases,
      checkRollups,
      checks,
      workflowRuns,
      issues,
      assignments,
    };
  }
}
