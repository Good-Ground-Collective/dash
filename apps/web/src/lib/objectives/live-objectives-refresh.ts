import { z } from 'zod';
import type { LiveEventStream } from '#lib/live/live-event-stream.ts';
import { ObjectivesLiveEvents } from '#lib/objectives/objectives-live-events.ts';

export const liveObjectivesRefreshPropsSchema = z.object({
  stream: z.custom<LiveEventStream>(
    (value) => value instanceof Object && 'subscribe' in value,
  ),
  refresh: z.custom<() => Promise<void>>((value) => value instanceof Function),
});

export type LiveObjectivesRefreshProps = z.input<
  typeof liveObjectivesRefreshPropsSchema
>;

/**
 * Loads the page again when Mission Control stores new objectives, so a ticket closed on
 * GitHub changes the page without a reload, and when the connection reopens after a drop,
 * because an event may have been missed. Events that land while a load is under way ask
 * for one more load afterwards, not one each.
 */
export class LiveObjectivesRefresh {
  private readonly stream: LiveEventStream;
  private readonly refresh: () => Promise<void>;
  private loading = false;
  private again = false;

  constructor(props: LiveObjectivesRefreshProps) {
    const valid = liveObjectivesRefreshPropsSchema.parse(props);
    this.stream = valid.stream;
    this.refresh = valid.refresh;
  }

  /** Follows Mission Control's live events until the returned function is called. */
  start(): () => void {
    return this.stream.subscribe({
      definition: ObjectivesLiveEvents.SYNCED,
      onEvent: () => void this.load(),
      onOpen: ({ reconnected }) => {
        if (reconnected) void this.load();
      },
    });
  }

  private async load(): Promise<void> {
    if (this.loading) {
      this.again = true;
      return;
    }

    this.loading = true;
    try {
      do {
        this.again = false;
        await this.refresh().catch(() => undefined);
      } while (this.again);
    } finally {
      this.loading = false;
    }
  }
}
