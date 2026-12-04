import {
  PullRequestReviewForbiddenError,
  PullRequestReviewUnreadableError,
  type PullRequestReviewSubmission,
  pullRequestReviewSubmissionSchema,
  type PullRequestReviewWriter,
  type SubmittedPullRequestReview,
} from '@dash/integrations-core';
import { z } from 'zod';

import {
  type GithubReviewFailure,
  githubPostedReviewSchema,
  githubRepositoryPathSchema,
} from '#src/contracts/github-pull-review/github-pull-review-response.ts';
import type { GithubRequest } from '#src/contracts/github-request.ts';
import { GithubReviewRefusals } from '#src/services/github-pull-review/github-review-refusals.ts';
import { GithubUserCalls } from '#src/services/github-user-calls/github-user-calls.ts';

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
    const review = {
      headers: GithubUserCalls.bearer(parsed),
      ...githubRepositoryPathSchema.parse(parsed.repository),
      pull_number: parsed.number,
      event: parsed.event,
      commit_id: parsed.commitSha,
    };

    const { data } = await GithubUserCalls.call(async () =>
      GithubReviewRefusals.guard({
        repository: parsed.repository,
        number: parsed.number,
        forbidden: ({ failure, error }) =>
          GithubPullReview.forbidden({ submission: parsed, failure, error }),
        post: async () =>
          this.request(
            'POST /repos/{owner}/{repo}/pulls/{pull_number}/reviews',
            parsed.body ? { ...review, body: parsed.body } : review,
          ),
      }),
    );

    const posted = githubPostedReviewSchema.safeParse(data);
    if (!posted.success) {
      throw new PullRequestReviewUnreadableError({
        repository: parsed.repository,
        cause: posted.error,
      });
    }
    return posted.data;
  }

  private static forbidden(props: {
    submission: PullRequestReviewSubmission;
    failure: GithubReviewFailure;
    error: unknown;
  }): PullRequestReviewForbiddenError {
    const { submission, failure, error } = props;
    return new PullRequestReviewForbiddenError({
      repository: submission.repository,
      missingPermission:
        /Resource not accessible by integration/iu.test(failure.text) ||
        /pull_requests=write/u.test(failure.acceptedPermissions),
      cause: error,
    });
  }
}
