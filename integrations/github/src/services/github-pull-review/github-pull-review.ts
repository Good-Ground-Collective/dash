import {
  PullRequestNotFoundError,
  PullRequestRateLimitedError,
  PullRequestReviewForbiddenError,
  PullRequestReviewRefusedError,
  type PullRequestReviewSubmission,
  pullRequestReviewSubmissionSchema,
  type PullRequestReviewWriter,
  type SubmittedPullRequestReview,
} from '@dash/integrations-core';
import { z } from 'zod';

import {
  type GithubReviewFailure,
  githubPostedReviewSchema,
  githubReviewFailureSchema,
} from '#src/contracts/github-pull-review/github-pull-review-response.ts';
import type { GithubRequest } from '#src/contracts/github-request.ts';
import { GithubRateLimitSignal } from '#src/services/github-graphql/github-rate-limit-signal.ts';
import { GithubUserCalls } from '#src/services/github-user-calls/github-user-calls.ts';

const spamWaitSeconds = 60;
const refusedMessageLimit = 200;

const githubPullReviewPropsSchema = z.object({
  request: z.custom<GithubRequest>((value) => value instanceof Function),
});

/**
 * Posts a pull request review as the person, with their GitHub App user token, so GitHub
 * credits the review to them. Rejects as `PullRequestReviewWriter` says. The post is never
 * retried, because a second one would be a second review.
 */
export class GithubPullReview implements PullRequestReviewWriter {
  private readonly request: GithubRequest;

  constructor(props: z.input<typeof githubPullReviewPropsSchema>) {
    this.request = githubPullReviewPropsSchema.parse(props).request;
  }

  async submit(
    submission: PullRequestReviewSubmission,
  ): Promise<SubmittedPullRequestReview> {
    const parsed = pullRequestReviewSubmissionSchema.parse(submission);
    const [owner = '', repo = ''] = parsed.repository.split('/');
    const review = {
      headers: GithubUserCalls.bearer(parsed),
      owner,
      repo,
      pull_number: parsed.number,
      event: parsed.event,
      commit_id: parsed.commitSha,
    };

    const { data } = await GithubUserCalls.call(async () =>
      GithubPullReview.guarded(parsed, async () =>
        this.request(
          'POST /repos/{owner}/{repo}/pulls/{pull_number}/reviews',
          parsed.body ? { ...review, body: parsed.body } : review,
        ),
      ),
    );

    return githubPostedReviewSchema.parse(data);
  }

  /** A spent budget comes first, then 403, 404 and 422 by what GitHub says. A 401 and anything else pass through. */
  private static async guarded<T>(
    submission: PullRequestReviewSubmission,
    post: () => Promise<T>,
  ): Promise<T> {
    try {
      return await post();
    } catch (error) {
      const now = new Date();
      const resetAt = GithubRateLimitSignal.fromHttpError({
        thrown: error,
        now,
      });
      if (resetAt !== null) {
        throw new PullRequestRateLimitedError({
          repository: submission.repository,
          resetAt,
          cause: error,
        });
      }
      const failure = githubReviewFailureSchema.safeParse(error);
      if (failure.success) {
        GithubPullReview.refuse({
          submission,
          failure: failure.data,
          now,
          error,
        });
      }
      throw error;
    }
  }

  /** Throws the typed refusal for a 403, 404 or 422, and returns for any other status. */
  private static refuse(props: {
    submission: PullRequestReviewSubmission;
    failure: GithubReviewFailure;
    now: Date;
    error: unknown;
  }): void {
    const { submission, failure, now, error } = props;
    const { repository } = submission;

    if (failure.status === 403) {
      throw new PullRequestReviewForbiddenError({
        repository,
        missingPermission:
          /Resource not accessible by integration/iu.test(failure.text) ||
          /pull_requests=write/u.test(failure.acceptedPermissions),
        cause: error,
      });
    }
    if (failure.status === 404) {
      throw new PullRequestNotFoundError({
        repository,
        number: submission.number,
      });
    }
    if (failure.status !== 422) {
      return;
    }
    if (/spammed|too quickly/iu.test(failure.text)) {
      const waitSeconds = failure.retryAfterSeconds ?? spamWaitSeconds;
      throw new PullRequestRateLimitedError({
        repository,
        resetAt: new Date(now.getTime() + waitSeconds * 1000),
        cause: error,
      });
    }
    throw new PullRequestReviewRefusedError({
      repository,
      reason: /own pull request/iu.test(failure.text)
        ? 'own-pull-request'
        : 'other',
      message: failure.text.trim().slice(0, refusedMessageLimit),
      cause: error,
    });
  }
}
