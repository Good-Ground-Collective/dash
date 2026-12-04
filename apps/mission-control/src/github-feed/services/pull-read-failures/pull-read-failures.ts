import {
  GuestTokenRejectedError,
  GuestTokenUnavailableError,
  PullRequestForbiddenError as ProviderForbiddenError,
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
  /** Always throws: the Mission Control error for a provider refusal, and anything else as it came. */
  static translate(props: { error: unknown; id: string }): never {
    const { error, id } = props;
    if (error instanceof ProviderNotFoundError) {
      throw new PullRequestUnknownError({ id });
    }
    if (error instanceof ProviderForbiddenError) {
      throw new PullRequestForbiddenError({ cause: error });
    }
    if (
      error instanceof ProviderRateLimitedError ||
      error instanceof TrackerRateLimitedError
    ) {
      throw new PullRequestRateLimitedError({ cause: error });
    }
    if (error instanceof GuestTokenRejectedError) {
      throw new PullRequestGuestTokenRejectedError({ cause: error });
    }
    if (error instanceof GuestTokenUnavailableError) {
      throw new PullRequestUnavailableError({ cause: error });
    }
    throw error;
  }
}
