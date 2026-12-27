import { z } from 'zod';

import { JiraSiteRateLimitedError } from '#src/connections/errors.ts';
import {
  FixedWindowPersonThrottle,
  type PersonThrottle,
} from '#src/connections/services/person-throttle/person-throttle.ts';

const jiraSiteThrottleSettingsSchema = z.object({
  windowSeconds: z.number().int().positive(),
  perPerson: z
    .number()
    .int()
    .positive()
    .describe('Site changes one person may make in a window.'),
});

export type JiraSiteThrottleSettings = z.input<
  typeof jiraSiteThrottleSettingsSchema
>;

/** Ten site changes per person every fifteen minutes: plenty to fix a mistyped token, far too few to test guessed ones. */
export const defaultJiraSiteThrottleSettings: JiraSiteThrottleSettings = {
  windowSeconds: 15 * 60,
  perPerson: 10,
};

/** Limits how often one person may add or remove Jira sites, or change their webhooks. */
export interface JiraSiteThrottle {
  /** Counts one change by `userId`, rejecting with `JiraSiteRateLimitedError` once their window is full. */
  attempt(props: { userId: string }): void;
}

/** A fixed window in memory for each person, answering a full window with `JiraSiteRateLimitedError`. */
export class WindowJiraSiteThrottle implements JiraSiteThrottle {
  private readonly window: PersonThrottle;

  constructor(props: JiraSiteThrottleSettings) {
    this.window = new FixedWindowPersonThrottle({
      ...jiraSiteThrottleSettingsSchema.parse(props),
      rejection: (rejection) => new JiraSiteRateLimitedError(rejection),
    });
  }

  attempt(props: { userId: string }): void {
    this.window.attempt(props);
  }
}
