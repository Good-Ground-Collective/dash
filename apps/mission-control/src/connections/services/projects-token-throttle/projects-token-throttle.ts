import { z } from 'zod';

import { ProjectsTokenRateLimitedError } from '#src/connections/errors.ts';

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

interface Window {
  startedAt: number;
  count: number;
}

/**
 * A fixed window in memory for each person. Mission Control runs as one process, and a
 * restart resetting the count is fine: an attacker can't cause one.
 */
export class WindowProjectsTokenThrottle implements ProjectsTokenThrottle {
  private readonly settings: z.infer<
    typeof projectsTokenThrottleSettingsSchema
  >;
  private readonly windows = new Map<string, Window>();

  constructor(props: ProjectsTokenThrottleSettings) {
    this.settings = projectsTokenThrottleSettingsSchema.parse(props);
  }

  attempt(props: { userId: string }): void {
    const now = Date.now();
    this.prune(now);

    const window = this.windows.get(props.userId);
    if (window === undefined) {
      this.windows.set(props.userId, { startedAt: now, count: 1 });
      return;
    }
    if (window.count >= this.settings.perPerson) {
      throw new ProjectsTokenRateLimitedError({
        retryAfterSeconds: Math.max(
          1,
          Math.ceil(
            (window.startedAt + this.windowMilliseconds() - now) / 1000,
          ),
        ),
      });
    }
    window.count += 1;
  }

  private prune(now: number): void {
    for (const [userId, window] of this.windows) {
      if (now - window.startedAt >= this.windowMilliseconds()) {
        this.windows.delete(userId);
      }
    }
  }

  private windowMilliseconds(): number {
    return this.settings.windowSeconds * 1000;
  }
}
