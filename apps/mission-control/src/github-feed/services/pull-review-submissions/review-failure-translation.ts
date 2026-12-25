import {
  GuestTokenForbiddenByOrganizationError,
  GuestTokenRejectedError,
  GuestTokenSsoRequiredError,
  PullRequestForbiddenError as ProviderForbiddenError,
  PullRequestNotFoundError as ProviderNotFoundError,
  PullRequestRateLimitedError as ProviderRateLimitedError,
  PullRequestReviewForbiddenError as ProviderReviewForbiddenError,
  PullRequestReviewRefusedError as ProviderReviewRefusedError,
} from '@dash/integrations-core';

import { GithubAuthorizeAgainError } from '#src/connections/errors.ts';
import type { ReviewTarget } from '#src/github-feed/contracts/pull-reviews/review-target.ts';
import {
  ConnectionNotReadableError,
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

export type CodedError = Error & { code: string };

/** What a failed review post means to the person. Anything not named here leaves it unknown whether GitHub took the review, so it never invites a second post. */
export class ReviewFailureTranslation {
  static of(error: Error, target: ReviewTarget): CodedError {
    const owner = PullReviewPermissionWording.ownerOf(target);
    if (
      error instanceof GithubAuthorizeAgainError ||
      error instanceof PullRequestUnavailableError ||
      error instanceof PullRequestGuestTokenUnreadableError
    ) {
      return error;
    }
    if (
      error instanceof ProviderReviewForbiddenError &&
      error.missingPermission
    ) {
      return new ReviewNotPermittedError({
        via: target.kind === 'owned' ? 'installation' : 'guest-token',
        owner,
        cause: error,
      });
    }
    if (
      error instanceof ProviderReviewForbiddenError ||
      error instanceof ProviderForbiddenError
    ) {
      return new PullRequestForbiddenError({ cause: error });
    }
    if (error instanceof ProviderNotFoundError) {
      return new PullRequestUnknownError({ id: target.nodeId });
    }
    if (error instanceof ProviderRateLimitedError) {
      return new PullRequestRateLimitedError({
        cause: error,
        resetAt: error.resetAt,
      });
    }
    if (error instanceof ProviderReviewRefusedError) {
      return error.reason === 'own-pull-request'
        ? new ReviewOwnPullRequestError({ cause: error })
        : new ReviewRefusedError({
            message: error.message.trim(),
            cause: error,
          });
    }
    if (
      error instanceof GuestTokenRejectedError ||
      error instanceof GuestTokenSsoRequiredError ||
      error instanceof GuestTokenForbiddenByOrganizationError
    ) {
      return new PullRequestGuestTokenRejectedError({ cause: error });
    }
    return new ReviewOutcomeUnknownError({ cause: error });
  }

  /** The failure for a post that had no writer to go to, so nothing was sent. */
  static unreachable(target: ReviewTarget): PullRequestUnavailableError {
    return new PullRequestUnavailableError({
      cause: new ConnectionNotReadableError({
        connectionId: target.connectionId,
      }),
    });
  }
}
