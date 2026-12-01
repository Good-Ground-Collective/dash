import { z } from 'zod';

import { GithubGuestRateLimitedError } from '#src/connections/errors.ts';
import {
  FixedWindowPersonThrottle,
  type PersonThrottle,
} from '#src/connections/services/person-throttle/person-throttle.ts';

const githubGuestThrottleSettingsSchema = z.object({
  windowSeconds: z.number().int().positive(),
  perPerson: z
    .number()
    .int()
    .positive()
    .describe('Guest connection changes one person may make in a window.'),
});

export type GithubGuestThrottleSettings = z.input<
  typeof githubGuestThrottleSettingsSchema
>;

/** Ten changes per person every fifteen minutes: plenty to fix a mistyped token, far too few to test guessed ones. */
export const defaultGithubGuestThrottleSettings: GithubGuestThrottleSettings = {
  windowSeconds: 15 * 60,
  perPerson: 10,
};

/** Limits how often one person may add or remove GitHub guest connections. */
export interface GithubGuestThrottle {
  /** Counts one change by `userId`, rejecting with `GithubGuestRateLimitedError` once their window is full. */
  attempt(props: { userId: string }): void;
}

/** A fixed window in memory for each person, answering a full window with `GithubGuestRateLimitedError`. */
export class WindowGithubGuestThrottle implements GithubGuestThrottle {
  private readonly window: PersonThrottle;

  constructor(props: GithubGuestThrottleSettings) {
    this.window = new FixedWindowPersonThrottle({
      ...githubGuestThrottleSettingsSchema.parse(props),
      rejection: (rejection) => new GithubGuestRateLimitedError(rejection),
    });
  }

  attempt(props: { userId: string }): void {
    this.window.attempt(props);
  }
}
