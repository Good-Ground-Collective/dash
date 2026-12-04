import {
  PullRequestNotFoundError,
  PullRequestRateLimitedError,
  type PullRequestReviewForbiddenError,
  PullRequestReviewRefusedError,
} from '@dash/integrations-core';

import {
  type GithubReviewFailure,
  githubReviewFailureSchema,
} from '#src/contracts/github-pull-review/github-pull-review-response.ts';
import { GithubRateLimitSignal } from '#src/services/github-graphql/github-rate-limit-signal.ts';

const spamWaitSeconds = 60;
const refusedMessageLimit = 200;

interface ReviewPost<T> {
  repository: string;
  number: number;
  /** What a 403 means for the credential in use. */
  forbidden: (props: {
    failure: GithubReviewFailure;
    error: unknown;
  }) => PullRequestReviewForbiddenError;
  post: () => Promise<T>;
}

/**
 * Says in Dash's terms why GitHub refused a review post, so the App's writer and the guest
 * writer refuse alike. Only a 403 differs between them, because what a missing permission
 * looks like depends on the credential, so each writer says what its 403 means.
 */
export class GithubReviewRefusals {
  /** A spent budget comes first, then 403, 404 and 422 by what GitHub says. A 401 and anything else pass through. */
  static async guard<T>(props: ReviewPost<T>): Promise<T> {
    try {
      return await props.post();
    } catch (error) {
      const now = new Date();
      const resetAt = GithubRateLimitSignal.fromHttpError({
        thrown: error,
        now,
      });
      if (resetAt !== null) {
        throw new PullRequestRateLimitedError({
          repository: props.repository,
          resetAt,
          cause: error,
        });
      }
      const failure = githubReviewFailureSchema.safeParse(error);
      const refusal = failure.success
        ? GithubReviewRefusals.refusalOf({
            ...props,
            failure: failure.data,
            now,
            error,
          })
        : null;
      throw refusal ?? error;
    }
  }

  /** The typed refusal for a 403, 404 or 422, or null for any other status. */
  private static refusalOf(
    props: Omit<ReviewPost<unknown>, 'post'> & {
      failure: GithubReviewFailure;
      now: Date;
      error: unknown;
    },
  ): Error | null {
    const { repository, failure, now, error } = props;

    if (failure.status === 403) {
      return props.forbidden({ failure, error });
    }
    if (failure.status === 404) {
      return new PullRequestNotFoundError({
        repository,
        number: props.number,
      });
    }
    if (failure.status !== 422) {
      return null;
    }
    if (/spammed|too quickly/iu.test(failure.text)) {
      const waitSeconds = failure.retryAfterSeconds ?? spamWaitSeconds;
      return new PullRequestRateLimitedError({
        repository,
        resetAt: new Date(now.getTime() + waitSeconds * 1000),
        cause: error,
      });
    }
    return new PullRequestReviewRefusedError({
      repository,
      reason: /own pull request/iu.test(failure.text)
        ? 'own-pull-request'
        : 'other',
      message: failure.text.trim().slice(0, refusedMessageLimit),
      cause: error,
    });
  }
}
