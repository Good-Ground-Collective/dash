import { z } from 'zod';

import { ProjectsTokenRateLimitedError } from '#src/connections/errors.ts';
import {
  FixedWindowPersonThrottle,
  type PersonThrottle,
} from '#src/connections/services/person-throttle/person-throttle.ts';

const projectsTokenThrottleSettingsSchema = z.object({
  windowSeconds: z.number().int().positive(),
  perPerson: z
    .number()
    .int()
    .positive()
    .describe('Token changes one person may make in a window.'),
});

export type ProjectsTokenThrottleSettings = z.input<
  typeof projectsTokenThrottleSettingsSchema
>;

/** Ten token changes per person every fifteen minutes: plenty to fix a mistyped token, far too few to test guessed ones. */
export const defaultProjectsTokenThrottleSettings: ProjectsTokenThrottleSettings =
  { windowSeconds: 15 * 60, perPerson: 10 };

/** Limits how often one person may save or remove Projects tokens. */
export interface ProjectsTokenThrottle {
  /** Counts one change by `userId`, rejecting with `ProjectsTokenRateLimitedError` once their window is full. */
  attempt(props: { userId: string }): void;
}

/** A fixed window in memory for each person, answering a full window with `ProjectsTokenRateLimitedError`. */
export class WindowProjectsTokenThrottle implements ProjectsTokenThrottle {
  private readonly window: PersonThrottle;

  constructor(props: ProjectsTokenThrottleSettings) {
    this.window = new FixedWindowPersonThrottle({
      ...projectsTokenThrottleSettingsSchema.parse(props),
      rejection: (rejection) => new ProjectsTokenRateLimitedError(rejection),
    });
  }

  attempt(props: { userId: string }): void {
    this.window.attempt(props);
  }
}
