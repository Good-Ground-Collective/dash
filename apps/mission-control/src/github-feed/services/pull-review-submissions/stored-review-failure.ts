import { GithubAuthorizeAgainError } from '#src/connections/errors.ts';
import type { PullReviewSubmissionRow } from '#src/github-feed/contracts/pull-reviews/pull-review-submission.ts';
import {
  PullRequestForbiddenError,
  PullRequestGuestTokenRejectedError,
  PullRequestGuestTokenUnreadableError,
  PullRequestRateLimitedError,
  PullRequestUnavailableError,
  PullRequestUnknownError,
} from '#src/github-feed/errors.ts';
import { PullReviewPermissionWording } from '#src/github-feed/services/pull-review-submissions/pull-review-permission-wording.ts';
import {
  ReviewNotPermittedError,
  ReviewOutcomeUnknownError,
  ReviewOwnPullRequestError,
  ReviewRefusedError,
} from '#src/github-feed/services/pull-review-submissions/pull-review-submission-errors.ts';

/** The error a failed review answers with each time its key is used again, rebuilt from the code stored on its audit row. A code this build doesn't know answers as an unknown outcome, the one answer that never invites a second post. */
export class StoredReviewFailure {
  static of(row: PullReviewSubmissionRow): Error {
    const owner = PullReviewPermissionWording.ownerOf(row);

    switch (row.errorCode) {
      case 'GITHUB_AUTHORIZE_AGAIN':
        return new GithubAuthorizeAgainError();
      case 'REVIEW_NOT_PERMITTED':
        return new ReviewNotPermittedError({
          via: row.connectionKind === 'owned' ? 'installation' : 'guest-token',
          owner,
        });
      case 'PULL_REQUEST_FORBIDDEN':
        return new PullRequestForbiddenError({ cause: undefined });
      case 'PULL_REQUEST_NOT_FOUND':
        return new PullRequestUnknownError({ id: row.pullRequestId });
      case 'PULL_REQUEST_RATE_LIMITED':
        return new PullRequestRateLimitedError({ cause: undefined });
      case 'REVIEW_REFUSED':
        return new ReviewRefusedError({
          message: 'GitHub did not take this review.',
        });
      case 'REVIEW_OWN_PULL_REQUEST':
        return new ReviewOwnPullRequestError();
      case 'GUEST_TOKEN_REJECTED':
        return new PullRequestGuestTokenRejectedError({ cause: undefined });
      case 'GUEST_TOKEN_UNREADABLE':
        return new PullRequestGuestTokenUnreadableError();
      case 'PULL_REQUEST_UNAVAILABLE':
        return new PullRequestUnavailableError({ cause: undefined });
      default:
        return new ReviewOutcomeUnknownError();
    }
  }
}
