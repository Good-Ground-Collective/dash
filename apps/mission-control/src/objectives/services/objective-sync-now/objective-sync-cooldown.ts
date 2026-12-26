import { z } from 'zod';

import { ObjectiveSyncCooldownError } from '#src/objectives/errors.ts';

export interface ObjectiveSyncCooldown {
  /**
   * Counts one Sync now of the connection, throwing `ObjectiveSyncCooldownError` while it cools
   * down. Returns how to take that Sync now back, for one that started no read.
   */
  attempt(props: { connectionId: string }): () => void;
}

const windowObjectiveSyncCooldownPropsSchema = z.object({
  windowSeconds: z.number().int().positive().default(60),
});

interface CoolingWindow {
  startedAt: number;
}

/** One Sync now per connection each window, held in memory, so a restart resets it. */
export class WindowObjectiveSyncCooldown implements ObjectiveSyncCooldown {
  private readonly windowMilliseconds: number;
  private readonly windows = new Map<string, CoolingWindow>();

  constructor(
    props: z.input<typeof windowObjectiveSyncCooldownPropsSchema> = {},
  ) {
    this.windowMilliseconds =
      windowObjectiveSyncCooldownPropsSchema.parse(props).windowSeconds * 1000;
  }

  attempt(props: { connectionId: string }): () => void {
    const now = Date.now();
    this.prune(now);

    const running = this.windows.get(props.connectionId);
    if (running !== undefined) {
      throw new ObjectiveSyncCooldownError({
        retryAfterSeconds: Math.max(
          1,
          Math.ceil((running.startedAt + this.windowMilliseconds - now) / 1000),
        ),
      });
    }

    const window = { startedAt: now };
    this.windows.set(props.connectionId, window);
    return () => {
      if (this.windows.get(props.connectionId) === window) {
        this.windows.delete(props.connectionId);
      }
    };
  }

  private prune(now: number): void {
    for (const [connectionId, window] of this.windows) {
      if (now - window.startedAt >= this.windowMilliseconds) {
        this.windows.delete(connectionId);
      }
    }
  }
}
