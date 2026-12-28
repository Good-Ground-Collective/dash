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
import type { Database } from '#src/platform/services/database/database.ts';

/** Every row the GitHub tables hold for some connections, read together. */
export class StoredGithubRows {
  static async within(props: { database: Database; ids: readonly string[] }) {
    const [pullRequestRows, checkRows] = await Promise.all([
      StoredGithubRows.pullRequestRows(props),
      StoredGithubRows.checkRows(props),
    ]);
    return { ...pullRequestRows, ...checkRows };
  }

  private static async pullRequestRows(props: {
    database: Database;
    ids: readonly string[];
  }) {
    const orm = props.database.orm;
    const within = [...props.ids];
    const [repositories, pullRequests, reviewRequests, reviewBotReviews] =
      await Promise.all([
        orm
          .select()
          .from(githubRepoTable)
          .where(inArray(githubRepoTable.connectionId, within)),
        orm
          .select()
          .from(githubPullRequestTable)
          .where(inArray(githubPullRequestTable.connectionId, within)),
        orm
          .select()
          .from(githubReviewRequestTable)
          .where(inArray(githubReviewRequestTable.connectionId, within)),
        orm
          .select()
          .from(githubReviewBotReviewTable)
          .where(inArray(githubReviewBotReviewTable.connectionId, within)),
      ]);
    return { repositories, pullRequests, reviewRequests, reviewBotReviews };
  }

  private static async checkRows(props: {
    database: Database;
    ids: readonly string[];
  }) {
    const orm = props.database.orm;
    const within = [...props.ids];
    const [releases, checkRollups, checks, workflowRuns, issues, assignments] =
      await Promise.all([
        orm
          .select()
          .from(githubReleaseTable)
          .where(inArray(githubReleaseTable.connectionId, within)),
        orm
          .select()
          .from(githubCheckRollupTable)
          .where(inArray(githubCheckRollupTable.connectionId, within)),
        orm
          .select()
          .from(githubCheckTable)
          .where(inArray(githubCheckTable.connectionId, within)),
        orm
          .select()
          .from(githubWorkflowRunTable)
          .where(inArray(githubWorkflowRunTable.connectionId, within)),
        orm
          .select()
          .from(githubIssueTable)
          .where(inArray(githubIssueTable.connectionId, within)),
        orm
          .select()
          .from(githubAssignmentTable)
          .where(inArray(githubAssignmentTable.connectionId, within)),
      ]);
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
