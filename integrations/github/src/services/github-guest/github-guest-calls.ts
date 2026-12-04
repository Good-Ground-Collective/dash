import {
  GuestTokenRejectedError,
  GuestTokenUnavailableError,
  TrackerRateLimitedError,
} from '@dash/integrations-core';

import { githubErrorStatusSchema } from '#src/contracts/github-error-status/github-error-status.ts';
import {
  GithubGraphqlError,
  GithubGuestRouteRefusedError,
  GithubRateLimitedError,
} from '#src/errors.ts';
import { GithubRateLimitSignal } from '#src/services/github-graphql/github-rate-limit-signal.ts';

/** Calls GitHub with a person's own token, and says in Dash's terms what a refusal means. */
export class GithubGuestCalls {
  /**
   * A 401 is the token being revoked, expired or never valid, a spent budget is a
   * `TrackerRateLimitedError`, and a 5xx or a failure that never reached GitHub is
   * `GuestTokenUnavailableError`. A `GithubRateLimitedError` from the GraphQL transport is
   * the same spent budget, and a `GithubGraphqlError` is GitHub's own answer, and a
   * `GithubGuestRouteRefusedError` is Dash refusing to send, so each passes through with every
   * other error for the caller to read.
   */
  static async call<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if (error instanceof GithubRateLimitedError) {
        throw new TrackerRateLimitedError({
          provider: 'github',
          resetAt: error.resetAt,
          cause: error,
        });
      }
      if (
        error instanceof GithubGraphqlError ||
        error instanceof GithubGuestRouteRefusedError
      ) {
        throw error;
      }
      const resetAt = GithubRateLimitSignal.fromHttpError({
        thrown: error,
        now: new Date(),
      });
      if (resetAt !== null) {
        throw new TrackerRateLimitedError({
          provider: 'github',
          resetAt,
          cause: error,
        });
      }
      const status = githubErrorStatusSchema.safeParse(error).data?.status;
      if (status === 401) {
        throw new GuestTokenRejectedError({ provider: 'github', cause: error });
      }
      if (status === undefined || status >= 500) {
        throw new GuestTokenUnavailableError({
          provider: 'github',
          cause: error,
        });
      }
      throw error;
    }
  }

  static authorization(props: { token: string }) {
    return { authorization: `token ${props.token}` };
  }
}
