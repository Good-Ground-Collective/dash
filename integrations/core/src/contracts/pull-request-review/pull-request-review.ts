import type {
  GuestPullRequestReviewSubmission,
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

/**
 * Posts one review with a token a person gave for a guest connection, never retrying. Rejects
 * with `GuestTokenRejectedError` when the provider no longer accepts the token,
 * `GuestTokenSsoRequiredError` when the organization requires the token to be authorized for
 * single sign-on, and otherwise as `PullRequestReviewWriter` says. `GuestTokenUnavailableError`
 * means a server error or a lost connection, so it is unknown whether the review was posted:
 * don’t retry it, and check the pull request’s reviews first. A failure that is not one of
 * these leaves it just as unknown: don’t retry it.
 */
export interface GuestPullRequestReviewWriter {
  submit(
    submission: GuestPullRequestReviewSubmission,
  ): Promise<SubmittedPullRequestReview>;
}
