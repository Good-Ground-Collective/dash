import {
  GuestTokenRejectedError,
  GuestTokenUnavailableError,
  PullRequestForbiddenError as ProviderForbiddenError,
  PullRequestHeadMovedError,
  PullRequestNotFoundError as ProviderNotFoundError,
  PullRequestRateLimitedError as ProviderRateLimitedError,
  TrackerRateLimitedError,
} from '@dash/integrations-core';

import {
  PullRequestForbiddenError,
  PullRequestGuestTokenRejectedError,
  PullRequestRateLimitedError,
  PullRequestUnavailableError,
  PullRequestUnknownError,
} from '#src/github-feed/errors.ts';

/** How a provider's refusal to read a pull request reaches the person asking. */
export class PullReadFailures {
  /** The Mission Control error for a provider refusal, for the caller to throw, and any other input as it came. */
  static translate<Failure>(props: { error: Failure; id: string }) {
    const { error, id } = props;
    if (error instanceof ProviderNotFoundError) {
      return new PullRequestUnknownError({ id });
    }
    if (error instanceof ProviderForbiddenError) {
      return new PullRequestForbiddenError({ cause: error });
    }
    if (
      error instanceof ProviderRateLimitedError ||
      error instanceof TrackerRateLimitedError
    ) {
      return new PullRequestRateLimitedError({ cause: error });
    }
    if (error instanceof GuestTokenRejectedError) {
      return new PullRequestGuestTokenRejectedError({ cause: error });
    }
    if (
      error instanceof GuestTokenUnavailableError ||
      error instanceof PullRequestHeadMovedError
    ) {
      return new PullRequestUnavailableError({ cause: error });
    }
    return error;
  }
}
