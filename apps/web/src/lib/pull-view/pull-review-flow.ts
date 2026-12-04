import { z } from 'zod';
import { MissionControlError } from '#lib/api/mission-control-error.ts';
import type {
  PullReviewResult,
  PullReviewSubmission,
} from '#lib/api/pull-reviews/pull-review-contracts.ts';
import type { PullReviewsClient } from '#lib/api/pull-reviews/pull-reviews.ts';

/**
 * What posting a review gave. `posted` carries GitHub's state for the review and where it is.
 * `stale` means the pull request got new commits since the person looked, so the page must reload.
 * `problem` is a definite refusal or failure to show in the dialog; the same review may be sent again under a fresh key.
 * `unknown` means Mission Control could not tell whether GitHub took the review, so the person must check the pull request before sending another. `signed-out` means the session is gone.
 */
export type PullReviewOutcome =
  | { kind: 'posted'; state: string; url: string }
  | { kind: 'signed-out' }
  | { kind: 'stale' }
  | { kind: 'unknown'; message: string }
  | { kind: 'problem'; message: string };

export const pullReviewFlowPropsSchema = z.object({
  client: z.custom<PullReviewsClient>(),
});

export type PullReviewFlowProps = z.input<typeof pullReviewFlowPropsSchema>;

const refusalCodes = new Set([
  'REVIEW_OWN_PULL_REQUEST',
  'REVIEW_NOT_OPEN',
  'REVIEW_NOT_PERMITTED',
  'GITHUB_AUTHORIZE_AGAIN',
  'REVIEW_THROTTLED',
  'PULL_REQUEST_RATE_LIMITED',
  'REVIEW_REFUSED',
  'REVIEW_IN_PROGRESS',
  'GUEST_TOKEN_REJECTED',
  'PULL_REQUEST_FORBIDDEN',
]);

const fallbackMessage = 'Dash couldn’t post your review. Try again.';

/** Posting the person's review from the pull request page, in the words the dialog shows. */
export class PullReviewFlow {
  private readonly client: PullReviewsClient;

  constructor(props: PullReviewFlowProps) {
    this.client = pullReviewFlowPropsSchema.parse(props).client;
  }

  async post(
    input: { id: string } & PullReviewSubmission,
  ): Promise<PullReviewOutcome> {
    try {
      const result: PullReviewResult = await this.client.submit(input);
      return { kind: 'posted', state: result.state, url: result.url };
    } catch (cause) {
      return PullReviewFlow.outcomeOf(cause);
    }
  }

  private static outcomeOf(cause: unknown): PullReviewOutcome {
    if (!(cause instanceof MissionControlError)) {
      return { kind: 'problem', message: fallbackMessage };
    }
    if (cause.status === 401) return { kind: 'signed-out' };
    if (cause.status === 409 && cause.code === 'REVIEW_HEAD_MOVED') {
      return { kind: 'stale' };
    }
    if (cause.code === 'REVIEW_OUTCOME_UNKNOWN') {
      return { kind: 'unknown', message: cause.message };
    }
    if (refusalCodes.has(cause.code)) {
      return { kind: 'problem', message: cause.message };
    }
    return { kind: 'problem', message: fallbackMessage };
  }
}
