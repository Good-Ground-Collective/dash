import { z } from 'zod';
import type {
  LiveEventDefinition,
  LiveEventStream,
} from '#lib/live/live-event-stream.ts';

export const liveFeedRefreshPropsSchema = z.object({
  stream: z.custom<LiveEventStream>(
    (value) => value instanceof Object && 'subscribe' in value,
  ),
  definitions: z
    .array(z.custom<LiveEventDefinition<unknown>>())
    .min(1)
    .describe('The live events that each ask the page to load again'),
  refresh: z.custom<() => Promise<void>>((value) => value instanceof Function),
});

export type LiveFeedRefreshProps = z.input<typeof liveFeedRefreshPropsSchema>;

/**
 * Loads the page again when Mission Control reports that what the page shows changed, so a
 * ticket closed or a pull request merged on GitHub changes the page without a reload, and
 * when the connection reopens after a drop, because an event may have been missed. Events
 * that land while a load is under way ask for one more load afterwards, not one each.
 * Every subscription shares the stream's one connection and so hears the same reopen; only
 * the first reacts to it, so a drop costs one load however many definitions there are.
 */
export class LiveFeedRefresh {
  private readonly stream: LiveEventStream;
  private readonly definitions: readonly LiveEventDefinition<unknown>[];
  private readonly refresh: () => Promise<void>;
  private loading = false;
  private again = false;

  constructor(props: LiveFeedRefreshProps) {
    const valid = liveFeedRefreshPropsSchema.parse(props);
    this.stream = valid.stream;
    this.definitions = valid.definitions;
    this.refresh = valid.refresh;
  }

  /** Follows Mission Control's live events until the returned function is called. */
  start(): () => void {
    const stops = this.definitions.map((definition, index) => {
      const reportsReconnect = index === 0;
      return this.stream.subscribe({
        definition,
        onEvent: () => void this.load(),
        onOpen: ({ reconnected }) => {
          if (reportsReconnect && reconnected) void this.load();
        },
      });
    });
    return () => {
      for (const stop of stops) stop();
    };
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
