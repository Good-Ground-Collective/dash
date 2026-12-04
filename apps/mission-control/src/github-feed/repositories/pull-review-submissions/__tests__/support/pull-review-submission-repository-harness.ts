import { GithubRecordsDatabase } from '#src/github-feed/__tests__/support/github-records-database.ts';
import { PullReviewSubmissionRequests } from '#src/github-feed/repositories/pull-review-submissions/__tests__/support/pull-review-submission-requests.ts';
import { DrizzlePullReviewSubmissionRepository } from '#src/github-feed/repositories/pull-review-submissions/pull-review-submission-repository.ts';

/** The repository over the test database, which must be open. */
export class PullReviewSubmissionRepositoryHarness {
  static over(
    store: GithubRecordsDatabase | undefined,
  ): DrizzlePullReviewSubmissionRepository {
    return new DrizzlePullReviewSubmissionRepository({
      database: GithubRecordsDatabase.required(store).database,
    });
  }

  /** The repository with Ada's default review already begun. */
  static async withBegun(store: GithubRecordsDatabase | undefined) {
    const submissions = PullReviewSubmissionRepositoryHarness.over(store);
    const { row } = await submissions.begin(
      PullReviewSubmissionRequests.begin(),
    );
    return { submissions, row };
  }
}
