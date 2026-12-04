import type { SubmittedPullRequestReview } from '@dash/integrations-core';

import type { PostedPullReview } from '#src/github-feed/contracts/pull-reviews/pull-review-request.ts';
import type {
  PullReviewEvent,
  PullReviewSubmissionRow,
} from '#src/github-feed/contracts/pull-reviews/pull-review-submission.ts';
import { ReviewReplay } from '#src/github-feed/services/pull-review-submissions/review-replay.ts';

/** A review's answer together with the connection that posted it, which a caller uses to refresh what Dash shows. */
export class SubmissionAnswers {
  /** What GitHub just accepted for `row`, answered as it was recorded. */
  static fresh(props: {
    row: PullReviewSubmissionRow;
    review: SubmittedPullRequestReview;
    finishedAt: Date;
  }): PostedPullReview {
    const { row, review } = props;
    return {
      connectionId: row.connectionId,
      connectionKind: row.connectionKind,
      replayed: false,
      submissionId: row.id,
      event: row.event,
      state: review.state,
      url: review.url,
      submittedAt: props.finishedAt.toISOString(),
      postedAs: row.postedAs,
    };
  }

  /** What a key used again gets back at `now`, or the error its record holds. */
  static replayed(
    row: PullReviewSubmissionRow,
    input: { id: string; event: PullReviewEvent; commitId: string },
    now: Date,
  ): PostedPullReview {
    return {
      ...ReviewReplay.answer(row, input, now),
      connectionId: row.connectionId,
      connectionKind: row.connectionKind,
      replayed: true,
    };
  }
}
