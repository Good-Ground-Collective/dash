import type {
  PullReviewEvent,
  PullReviewSubmissionRow,
} from '#src/github-feed/contracts/pull-reviews/pull-review-submission.ts';
import type { PullReviewResult } from '#src/github-feed/contracts/pull-reviews/pull-review-submissions.ts';
import { ReviewInProgressError } from '#src/github-feed/services/pull-review-submissions/pull-review-submission-errors.ts';
import { StoredReviewFailure } from '#src/github-feed/services/pull-review-submissions/stored-review-failure.ts';

const reviewStates = {
  APPROVE: 'APPROVED',
  REQUEST_CHANGES: 'CHANGES_REQUESTED',
  COMMENT: 'COMMENTED',
} as const satisfies Record<PullReviewEvent, PullReviewResult['state']>;

/** What a key used a second time gets back: the recorded review, or the recorded failure, and never a second post. */
export class ReviewReplay {
  static answer(row: PullReviewSubmissionRow): PullReviewResult {
    if (row.status === 'pending') {
      throw new ReviewInProgressError();
    }
    if (
      row.status === 'failed' ||
      row.githubReviewUrl === null ||
      row.finishedAt === null
    ) {
      throw StoredReviewFailure.of(row);
    }

    return {
      submissionId: row.id,
      event: row.event,
      state: reviewStates[row.event],
      url: row.githubReviewUrl,
      submittedAt: row.finishedAt.toISOString(),
      postedAs: row.postedAs,
    };
  }
}
