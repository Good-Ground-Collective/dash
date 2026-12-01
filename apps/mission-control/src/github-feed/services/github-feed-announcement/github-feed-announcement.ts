import { z } from 'zod';

import {
  githubFeedSyncedEventSchema,
  githubFeedSyncedEventType,
} from '#src/github-feed/contracts/github-feed-live-events.ts';
import type { SyncOutcome } from '#src/github-feed/services/github-reconcile/github-reconcile.ts';
import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';

/** Tells the people a connection's feed belongs to that a read changed it. */
export interface GithubFeedAnnouncement {
  announce(props: { connectionId: string; outcome: SyncOutcome }): void;
}

const liveGithubFeedAnnouncementPropsSchema = z.object({
  liveEvents: z.custom<LiveEvents>(),
});

/**
 * Sends `github.feed.synced` to the person who made the connection once a read has stored
 * its records, so a PR merged on GitHub stops showing as open on their open pages without a
 * reload. The feed is per person, so the event goes to the connecting person alone; a read
 * that stored nothing, and a connection no person made, announce nothing.
 */
export class LiveGithubFeedAnnouncement implements GithubFeedAnnouncement {
  private readonly liveEvents: LiveEvents;

  constructor(props: z.input<typeof liveGithubFeedAnnouncementPropsSchema>) {
    this.liveEvents =
      liveGithubFeedAnnouncementPropsSchema.parse(props).liveEvents;
  }

  announce(props: { connectionId: string; outcome: SyncOutcome }): void {
    const { outcome } = props;
    if (outcome.status !== 'synced' || outcome.connectedBy === null) {
      return;
    }

    this.liveEvents.publish({
      type: githubFeedSyncedEventType,
      audience: { kind: 'person', userId: outcome.connectedBy },
      data: githubFeedSyncedEventSchema.parse({
        connectionId: props.connectionId,
      }),
    });
  }
}
