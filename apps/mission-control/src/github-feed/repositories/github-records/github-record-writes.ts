import type { GithubRecords } from '#src/github-feed/contracts/github-records.ts';
import {
  githubCheckRollupTable,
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

/**
 * The rows one read upserts into each GitHub table, apart from checks, which keep when they began
 * failing.
 */
export class GithubRecordWrites {
  static of(props: {
    connectionId: string;
    records: GithubRecords;
    syncedAt: Date;
  }) {
    const { records } = props;
    const stamp = {
      connectionId: props.connectionId,
      syncedAt: props.syncedAt,
    };
    const dated = <T extends { updatedAt: string }>(record: T) => ({
      ...record,
      ...stamp,
      updatedAt: new Date(record.updatedAt),
    });
    const pullRequest = (record: GithubRecords['pullRequests'][number]) => ({
      ...dated(record),
      mergedAt: record.mergedAt === null ? null : new Date(record.mergedAt),
      createdAt: new Date(record.createdAt),
    });
    const release = (record: GithubRecords['releases'][number]) => ({
      ...record,
      ...stamp,
      createdAt: record.createdAt === null ? null : new Date(record.createdAt),
      publishedAt: new Date(record.publishedAt),
    });
    const review = (record: GithubRecords['reviewBotReviews'][number]) => ({
      ...record,
      ...stamp,
      submittedAt: new Date(record.submittedAt),
    });
    const stamped = <T extends object>(record: T) => ({ ...record, ...stamp });

    return [
      { table: githubRepoTable, rows: records.repositories.map(stamped) },
      {
        table: githubPullRequestTable,
        rows: records.pullRequests.map(pullRequest),
      },
      { table: githubReleaseTable, rows: records.releases.map(release) },
      {
        table: githubReviewRequestTable,
        rows: records.reviewRequests.map(stamped),
      },
      {
        table: githubCheckRollupTable,
        rows: records.checkRollups.map(stamped),
      },
      {
        table: githubReviewBotReviewTable,
        rows: records.reviewBotReviews.map(review),
      },
      { table: githubWorkflowRunTable, rows: records.workflowRuns.map(dated) },
      { table: githubIssueTable, rows: records.issues.map(dated) },
      { table: githubAssignmentTable, rows: records.assignments.map(stamped) },
    ] as const;
  }
}
