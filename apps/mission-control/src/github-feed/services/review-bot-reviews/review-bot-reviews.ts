import type { ActivityPullRequest } from '@dash/integrations-core';

import type { GithubReviewBotReviewRecord } from '#src/github-feed/contracts/github-records.ts';
import { ReviewBotEnvironment } from '#src/platform/definitions/config/review-bot-environment.ts';

const reviewBotStates = {
  APPROVED: 'approved',
  CHANGES_REQUESTED: 'changes_requested',
  COMMENTED: 'commented',
} as const;

/**
 * The review bot's verdict on a pull request: its latest review, matched by login the way
 * GraphQL and REST each spell it. A review that was dismissed, or whose commit the provider
 * no longer has, is no verdict and is left out.
 */
export class ReviewBotReviews {
  static of(props: {
    pullRequest: ActivityPullRequest;
    reviewBotLogin: string;
  }): GithubReviewBotReviewRecord[] {
    const { pullRequest, reviewBotLogin } = props;
    const review = pullRequest.latestReviews.find(
      ({ login }) =>
        ReviewBotEnvironment.normalizeLogin(login) === reviewBotLogin,
    );
    if (
      review === undefined ||
      review.commitSha === null ||
      review.state === 'DISMISSED'
    ) {
      return [];
    }

    return [
      {
        pullRequestNodeId: pullRequest.externalId,
        headSha: review.commitSha,
        state: reviewBotStates[review.state],
        submittedAt: new Date(review.submittedAt).toISOString(),
      },
    ];
  }
}
