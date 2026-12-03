import type { ActivityPullRequest } from '@dash/integrations-core';

import type { GithubReviewBotReviewRecord } from '#src/github-feed/contracts/github-records.ts';
import { normalizedLoginSchema } from '#src/github-feed/contracts/review-bot-login.ts';

const reviewBotStates = {
  APPROVED: 'approved',
  CHANGES_REQUESTED: 'changes_requested',
  COMMENTED: 'commented',
} as const;

/**
 * The latest review of a pull request by each Bot account that reviewed it, whichever bots a
 * connection lists, so the list can change without another read. The login is normalised
 * the way a listed one is. A review by a person is left out, and so is one that was
 * dismissed or whose commit the provider no longer has: neither is a verdict.
 */
export class ReviewBotReviews {
  static of(props: {
    pullRequest: ActivityPullRequest;
  }): GithubReviewBotReviewRecord[] {
    const { pullRequest } = props;

    return pullRequest.latestReviews.flatMap((review) => {
      if (
        !review.bot ||
        review.commitSha === null ||
        review.state === 'DISMISSED'
      ) {
        return [];
      }

      return [
        {
          pullRequestNodeId: pullRequest.externalId,
          reviewerLogin: normalizedLoginSchema.parse(review.login),
          headSha: review.commitSha,
          state: reviewBotStates[review.state],
          submittedAt: new Date(review.submittedAt).toISOString(),
        },
      ];
    });
  }
}
