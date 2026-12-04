import { z } from 'zod';

import {
  FixedWindowPersonThrottle,
  type PersonThrottle,
} from '#src/connections/services/person-throttle/person-throttle.ts';
import { ReviewPicksRateLimitedError } from '#src/review-picks/errors.ts';

const reviewPickReevaluationThrottleSettingsSchema = z.object({
  windowSeconds: z.number().int().positive(),
  perPerson: z
    .number()
    .int()
    .positive()
    .describe('Re-evaluations one person may ask for in a window.'),
});

export type ReviewPickReevaluationThrottleSettings = z.input<
  typeof reviewPickReevaluationThrottleSettingsSchema
>;

/** Five re-evaluations per person every ten minutes: enough to retry after a push, too few for a click that spends the budget to be held down. */
export const defaultReviewPickReevaluationThrottleSettings: ReviewPickReevaluationThrottleSettings =
  {
    windowSeconds: 10 * 60,
    perPerson: 5,
  };

/** Limits how often one person may ask for picks to be run again. */
export interface ReviewPickReevaluationThrottle {
  /** Counts one request by `userId`, rejecting with `ReviewPicksRateLimitedError` once their window is full. */
  attempt(props: { userId: string }): void;
}

/** A fixed window in memory for each person, answering a full window with `ReviewPicksRateLimitedError`. */
export class WindowReviewPickReevaluationThrottle implements ReviewPickReevaluationThrottle {
  private readonly window: PersonThrottle;

  constructor(
    props: ReviewPickReevaluationThrottleSettings = defaultReviewPickReevaluationThrottleSettings,
  ) {
    this.window = new FixedWindowPersonThrottle({
      ...reviewPickReevaluationThrottleSettingsSchema.parse(props),
      rejection: (rejection) => new ReviewPicksRateLimitedError(rejection),
    });
  }

  attempt(props: { userId: string }): void {
    this.window.attempt(props);
  }
}
