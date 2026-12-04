import type {
  PullReviewEvent,
  PullReviewSubmissionRow,
} from '#src/github-feed/contracts/pull-reviews/pull-review-submission.ts';
import type { PullReviewResult } from '#src/github-feed/contracts/pull-reviews/pull-review-request.ts';
import {
  ReviewInProgressError,
  ReviewKeyReusedError,
  ReviewOutcomeUnknownError,
} from '#src/github-feed/services/pull-review-submissions/pull-review-submission-errors.ts';
import { StoredReviewFailure } from '#src/github-feed/services/pull-review-submissions/stored-review-failure.ts';

const reviewStates = {
  APPROVE: 'APPROVED',
  REQUEST_CHANGES: 'CHANGES_REQUESTED',
  COMMENT: 'COMMENTED',
} as const satisfies Record<PullReviewEvent, PullReviewResult['state']>;

/** How long a review may stay pending before a key used again is told its outcome is unknown rather than in progress: past this, the record was most likely never finished. */
export const pendingReviewStaleMilliseconds = 5 * 60 * 1000;

/** What a key used a second time gets back: the recorded review, or the recorded failure, and never a second post. A record still pending after `pendingReviewStaleMilliseconds` answers `ReviewOutcomeUnknownError`, so a lost finish does not block its key forever. */
export class ReviewReplay {
  static answer(
    row: PullReviewSubmissionRow,
    input: { id: string; event: PullReviewEvent; commitId: string },
    now: Date,
  ): PullReviewResult {
    if (
      row.pullRequestId !== input.id ||
      row.event !== input.event ||
      row.commitId !== input.commitId
    ) {
      throw new ReviewKeyReusedError();
    }
    if (row.status === 'pending') {
      if (
        now.getTime() - row.requestedAt.getTime() >
        pendingReviewStaleMilliseconds
      ) {
        throw new ReviewOutcomeUnknownError();
      }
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
