import {
  adaId,
  ownedId,
} from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import { GithubRecordsDatabase } from '#src/github-feed/__tests__/support/github-records-database.ts';
import type { BeginPullReviewSubmissionProps } from '#src/github-feed/contracts/pull-reviews/pull-review-submission.ts';
import { DrizzlePullReviewSubmissionRepository } from '#src/github-feed/repositories/pull-review-submissions/pull-review-submission-repository.ts';

export const requestedAt = new Date('2026-12-03T12:00:00.000Z');
export const finishedAt = new Date('2026-12-03T12:00:05.000Z');
export const firstKey = '30000000-0000-4000-8000-000000000001';
export const secondKey = '30000000-0000-4000-8000-000000000002';

export const submittedOutcome = {
  status: 'submitted',
  githubReviewId: '99',
  githubReviewUrl: 'https://github.com/acme/app/pull/7#review-99',
} as const;

/** Ada's approval of acme/app#7 over her owned connection, with any field overridden. */
export class PullReviewSubmissionRequests {
  static begin(
    overrides: Partial<BeginPullReviewSubmissionProps> = {},
  ): BeginPullReviewSubmissionProps {
    return {
      userId: adaId,
      idempotencyKey: firstKey,
      pullRequestId: 'PR_1',
      connectionId: ownedId,
      connectionKind: 'owned',
      repository: 'acme/app',
      number: 7,
      event: 'APPROVE',
      body: 'Looks good.',
      commitId: 'abc123',
      postedAs: 'ada',
      requestedAt,
      ...overrides,
    };
  }
}

/** The repository over the test database, which must be open. */
export class Submissions {
  static over(
    store: GithubRecordsDatabase | undefined,
  ): DrizzlePullReviewSubmissionRepository {
    return new DrizzlePullReviewSubmissionRepository({
      database: GithubRecordsDatabase.required(store).database,
    });
  }

  /** The repository with Ada's default review already begun. */
  static async withBegun(store: GithubRecordsDatabase | undefined) {
    const submissions = Submissions.over(store);
    const { row } = await submissions.begin(
      PullReviewSubmissionRequests.begin(),
    );
    return { submissions, row };
  }
}
