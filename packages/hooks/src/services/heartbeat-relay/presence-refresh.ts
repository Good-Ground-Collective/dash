import { z } from 'zod';

import { MissionControlRefusedKeyError } from '#src/errors.js';
import type { HookLog } from '#src/services/hook-log/hook-log.js';
import type { PresenceCache } from '#src/services/presence-cache/presence-cache.js';

const presenceRefreshPropsSchema = z.object({
  cache: z.custom<PresenceCache>(),
  log: z.custom<HookLog>(),
  intervalMs: z.int().positive(),
});

export type PresenceRefreshProps = z.input<typeof presenceRefreshPropsSchema>;

/** Keeps the cached "I'm away" flag fresh from inside the relay's pass. */
export interface PresenceRefresher {
  /** Refreshes the cache when `intervalMs` has passed since the last attempt, whether or not that attempt worked. Throws only what retrying can't fix. */
  refreshIfDue(): Promise<void>;
}

/**
 * A `PresenceRefresher` for which presence is best-effort: any failure but a refused key, including failing to write the cache file, is logged,
 * once per run of consecutive failures, and swallowed, so a failing presence refresh never blocks the
 * relay's idle exit or delays heartbeats. The next attempt waits a full interval and the cache keeps
 * its last content. `MissionControlRefusedKeyError` still propagates, as the key is refused for
 * every route.
 */
export class BestEffortPresenceRefresh implements PresenceRefresher {
  private readonly cache: PresenceCache;
  private readonly log: HookLog;
  private readonly intervalMs: number;
  private dueAt = 0;
  private failing = false;

  constructor(props: PresenceRefreshProps) {
    const valid = presenceRefreshPropsSchema.parse(props);

    this.cache = valid.cache;
    this.log = valid.log;
    this.intervalMs = valid.intervalMs;
  }

  async refreshIfDue(): Promise<void> {
    if (Date.now() < this.dueAt) {
      return;
    }
    this.dueAt = Date.now() + this.intervalMs;
    try {
      await this.cache.refresh();
      this.failing = false;
    } catch (cause) {
      if (cause instanceof MissionControlRefusedKeyError) {
        throw cause;
      }
      if (!this.failing) {
        this.log.failure({ event: 'relay', cause, now: new Date() });
      }
      this.failing = true;
    }
  }
}
