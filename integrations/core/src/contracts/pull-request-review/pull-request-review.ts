import type {
  PullRequestReviewSubmission,
  SubmittedPullRequestReview,
} from '#src/contracts/pull-request-review/pull-request-review-records.ts';

/**
 * Posts one review on a pull request as the person who holds the token, never as the
 * provider’s app, and never retries. Rejects with `GrantRevokedError` when the provider no
 * longer accepts the token, `PullRequestNotFoundError` when the provider has no such pull
 * request or the token can’t see its repository, `PullRequestReviewForbiddenError` when the
 * token lacks the permission to review, `PullRequestRateLimitedError` when the provider is
 * limiting the person’s calls, and `PullRequestReviewRefusedError` when the provider won’t
 * take the review. Rejects with `PullRequestReviewUnreadableError` when the provider
 * accepted the review but its answer could not be read: the review is posted, so don’t
 * retry. Any other rejection, such as a server error or a lost connection, leaves it
 * unknown whether the review was posted: don’t retry it, and check the pull request’s
 * reviews first.
 */
export interface PullRequestReviewWriter {
  submit(
    submission: PullRequestReviewSubmission,
  ): Promise<SubmittedPullRequestReview>;
}
