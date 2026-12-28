import type { GithubRecords } from '#src/github-feed/contracts/github-records.ts';
import { GithubRecordRows } from '#src/github-feed/repositories/github-records/github-record-rows.ts';
import { StoredGithubRows } from '#src/github-feed/repositories/github-records/stored-github-rows.ts';
import type { DatabaseExecutor } from '#src/platform/services/database/database.ts';

/** The stored records of some GitHub connections, each connection's apart from the others'. */
export class GithubRecordsByConnection {
  static async within(props: {
    executor: DatabaseExecutor;
    ids: readonly string[];
  }): Promise<Map<string, GithubRecords>> {
    const { executor, ids } = props;
    if (ids.length === 0) {
      return new Map();
    }
    const rows = await StoredGithubRows.within({
      executor,
      ids,
    });
    const of = <T extends { connectionId: string }>(
      table: readonly T[],
      id: string,
    ) => table.filter((row) => row.connectionId === id);

    return new Map(
      ids.map((id) => [
        id,
        {
          repositories: of(rows.repositories, id).map(
            GithubRecordRows.repository,
          ),
          pullRequests: of(rows.pullRequests, id).map(
            GithubRecordRows.pullRequest,
          ),
          releases: of(rows.releases, id).map(GithubRecordRows.release),
          reviewRequests: of(rows.reviewRequests, id).map(
            GithubRecordRows.reviewRequest,
          ),
          checkRollups: of(rows.checkRollups, id).map(
            GithubRecordRows.checkRollup,
          ),
          reviewBotReviews: of(rows.reviewBotReviews, id).map(
            GithubRecordRows.reviewBotReview,
          ),
          checks: of(rows.checks, id).map(GithubRecordRows.check),
          workflowRuns: of(rows.workflowRuns, id).map(
            GithubRecordRows.workflowRun,
          ),
          issues: of(rows.issues, id).map(GithubRecordRows.issue),
          assignments: of(rows.assignments, id).map(
            GithubRecordRows.assignment,
          ),
        },
      ]),
    );
  }

  /** What a connection that has stored nothing holds. */
  static none(): GithubRecords {
    return {
      repositories: [],
      pullRequests: [],
      releases: [],
      reviewRequests: [],
      checkRollups: [],
      reviewBotReviews: [],
      checks: [],
      workflowRuns: [],
      issues: [],
      assignments: [],
    };
  }
}
