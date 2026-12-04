import { z } from 'zod';

import {
  FixedWindowPersonThrottle,
  type PersonThrottle,
} from '#src/connections/services/person-throttle/person-throttle.ts';
import { ReviewThrottledError } from '#src/github-feed/services/pull-review-submissions/pull-review-submission-errors.ts';

const pullReviewThrottleSettingsSchema = z.object({
  windowSeconds: z.number().int().positive(),
  perPerson: z
    .number()
    .int()
    .positive()
    .describe('Reviews one person may post in a window.'),
});

export type PullReviewThrottleSettings = z.input<
  typeof pullReviewThrottleSettingsSchema
>;

/** Twenty reviews per person every ten minutes: far more than anyone reads, so only a runaway client reaches it. */
export const defaultPullReviewThrottleSettings: PullReviewThrottleSettings = {
  windowSeconds: 10 * 60,
  perPerson: 20,
};

/** Limits how often one person may post reviews. */
export interface PullReviewThrottle {
  /** Counts one review by `userId`, rejecting with `ReviewThrottledError` once their window is full. */
  attempt(props: { userId: string }): void;
}

/** A fixed window in memory for each person, answering a full window with `ReviewThrottledError`. */
export class WindowPullReviewThrottle implements PullReviewThrottle {
  private readonly window: PersonThrottle;

  constructor(
    props: PullReviewThrottleSettings = defaultPullReviewThrottleSettings,
  ) {
    this.window = new FixedWindowPersonThrottle({
      ...pullReviewThrottleSettingsSchema.parse(props),
      rejection: (rejection) => new ReviewThrottledError(rejection),
    });
  }

  attempt(props: { userId: string }): void {
    this.window.attempt(props);
  }
}
