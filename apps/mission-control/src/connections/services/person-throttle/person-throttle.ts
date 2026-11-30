import { z } from 'zod';

const fixedWindowPersonThrottlePropsSchema = z.object({
  windowSeconds: z.number().int().positive(),
  perPerson: z
    .number()
    .int()
    .positive()
    .describe('Changes one person may make in a window.'),
  rejection: z
    .custom<(props: { retryAfterSeconds: number }) => Error>()
    .describe(
      'Builds the error thrown once a person’s window is full, so each kind of change answers in its own terms.',
    ),
});

export type FixedWindowPersonThrottleProps = z.input<
  typeof fixedWindowPersonThrottlePropsSchema
>;

/** Limits how often one person may make a kind of change. */
export interface PersonThrottle {
  /** Counts one change by `userId`, throwing the configured rejection once their window is full. */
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
export class FixedWindowPersonThrottle implements PersonThrottle {
  private readonly settings: z.infer<
    typeof fixedWindowPersonThrottlePropsSchema
  >;
  private readonly windows = new Map<string, Window>();

  constructor(props: FixedWindowPersonThrottleProps) {
    this.settings = fixedWindowPersonThrottlePropsSchema.parse(props);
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
      throw this.settings.rejection({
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
