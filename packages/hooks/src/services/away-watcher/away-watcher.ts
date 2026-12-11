import { z } from 'zod';

import { PresenceFile } from '#src/services/presence-cache/presence-file.js';

const awayWatcherPropsSchema = z.object({
  presence: z.instanceof(PresenceFile),
  intervalMs: z
    .int()
    .positive()
    .describe('How often `away.json` is read while the watch runs.'),
});

export type AwayWatcherProps = z.input<typeof awayWatcherPropsSchema>;

/** Reads "I'm away" from the presence cache, and calls back when it turns off. */
export class AwayWatcher {
  private readonly presence: PresenceFile;
  private readonly intervalMs: number;

  constructor(props: AwayWatcherProps) {
    const valid = awayWatcherPropsSchema.parse(props);

    this.presence = valid.presence;
    this.intervalMs = valid.intervalMs;
  }

  /** A missing or unreadable `away.json` means not away. */
  async isAway(): Promise<boolean> {
    return (await this.presence.read())?.away === true;
  }

  /** Calls `onAwayOff` each poll while the owner is not away. Stop it with `clearInterval`. */
  watch(onAwayOff: () => void): NodeJS.Timeout {
    return setInterval(() => {
      void this.isAway().then((away) => {
        if (!away) {
          onAwayOff();
        }
      });
    }, this.intervalMs);
  }
}
