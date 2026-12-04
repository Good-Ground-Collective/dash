import {
  type GuestPullRequestReviewSubmission,
  guestPullRequestReviewSubmissionSchema,
  type GuestPullRequestReviewWriter,
  GuestTokenSsoRequiredError,
  PullRequestRateLimitedError,
  PullRequestReviewForbiddenError,
  PullRequestReviewUnreadableError,
  type SubmittedPullRequestReview,
  TrackerRateLimitedError,
} from '@dash/integrations-core';
import { z } from 'zod';

import {
  type GithubReviewFailure,
  githubPostedReviewSchema,
  githubRepositoryPathSchema,
} from '#src/contracts/github-pull-review/github-pull-review-response.ts';
import { githubSsoRefusalSchema } from '#src/contracts/github-guest/github-guest-token-headers.ts';
import { GithubGuestCalls } from '#src/services/github-guest/github-guest-calls.ts';
import {
  type GithubGuestTransport,
  OctokitGithubGuestTransport,
} from '#src/services/github-guest/github-guest-transport.ts';
import { GithubReviewRefusals } from '#src/services/github-pull-review/github-review-refusals.ts';

const githubGuestReviewWriterPropsSchema = z.object({
  transport: z.custom<GithubGuestTransport>(
    (value) => value instanceof OctokitGithubGuestTransport,
  ),
});

/**
 * Posts a pull request review with a person's own guest token, through the guest transport's
 * one write. Rejects as `GuestPullRequestReviewWriter` says, refusing the same way the App's
 * writer does. The post is never retried, because a second one would be a second review, and
 * never goes through the conditional reads, which swallow a 403 and cache.
 *
 * A classic token lacking the `repo` scope, or a fine-grained one lacking Pull requests: write,
 * is only found out by posting, so a 403 naming either is the token missing the permission.
 */
export class GithubGuestReviewWriter implements GuestPullRequestReviewWriter {
  private readonly transport: GithubGuestTransport;

  constructor(props: z.input<typeof githubGuestReviewWriterPropsSchema>) {
    this.transport = githubGuestReviewWriterPropsSchema.parse(props).transport;
  }

  async submit(
    submission: GuestPullRequestReviewSubmission,
  ): Promise<SubmittedPullRequestReview> {
    const parsed = guestPullRequestReviewSubmissionSchema.parse(submission);
    const { owner, repo } = githubRepositoryPathSchema.parse(parsed.repository);

    const review = {
      owner,
      repo,
      pullNumber: parsed.number,
      event: parsed.event,
      commitId: parsed.commitSha,
      token: parsed.token,
    };

    const { data } = await GithubReviewRefusals.guard({
      repository: parsed.repository,
      number: parsed.number,
      forbidden: ({ failure, error }) =>
        new PullRequestReviewForbiddenError({
          repository: parsed.repository,
          missingPermission: GithubGuestReviewWriter.missesPermission(failure),
          cause: error,
        }),
      post: async () =>
        GithubGuestReviewWriter.asReviewFailure({
          owner,
          repository: parsed.repository,
          post: async () =>
            GithubGuestCalls.call(async () =>
              this.transport.postReview(
                parsed.body ? { ...review, body: parsed.body } : review,
              ),
            ),
        }),
    });

    const posted = githubPostedReviewSchema.safeParse(data);
    if (!posted.success) {
      throw new PullRequestReviewUnreadableError({
        repository: parsed.repository,
        cause: posted.error,
      });
    }
    return posted.data;
  }

  /** A token whose organization has not authorized it for single sign-on, and a spent budget, in the terms of a review. */
  private static async asReviewFailure<T>(props: {
    owner: string;
    repository: string;
    post: () => Promise<T>;
  }): Promise<T> {
    try {
      return await props.post();
    } catch (error) {
      if (error instanceof TrackerRateLimitedError) {
        throw new PullRequestRateLimitedError({
          repository: props.repository,
          resetAt: error.resetAt,
          cause: error,
        });
      }
      const sso = githubSsoRefusalSchema.safeParse(error);
      if (sso.success) {
        throw new GuestTokenSsoRequiredError({
          provider: 'github',
          organization: props.owner,
          authorizeUrl: sso.data.authorizeUrl,
          cause: error,
        });
      }
      throw error;
    }
  }

  /** GitHub names what the token lacks: a fine-grained token by its message or permission, a classic one by accepted scopes naming `repo` while the token's own `X-OAuth-Scopes` lacks it (GitHub sends the accepted scopes on every answer, so an absent `X-OAuth-Scopes` counts for nothing). */
  private static missesPermission(failure: GithubReviewFailure): boolean {
    return (
      /Resource not accessible by personal access token/iu.test(failure.text) ||
      /pull_requests=write/u.test(failure.acceptedPermissions) ||
      (failure.acceptedScopes.includes('repo') &&
        failure.tokenScopes !== null &&
        !failure.tokenScopes.includes('repo'))
    );
  }
}
