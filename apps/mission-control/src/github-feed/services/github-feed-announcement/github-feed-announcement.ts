import { z } from 'zod';

import {
  githubFeedSyncedEventSchema,
  githubFeedSyncedEventType,
} from '#src/github-feed/contracts/github-feed-live-events.ts';
import type { SyncOutcome } from '#src/github-feed/services/github-reconcile/github-reconcile.ts';
import type { WorkspacePersonLiveEvent } from '#src/live/contracts/live-event.ts';
import type { LiveEventPublisher } from '#src/live/services/live-events/live-events.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';

/** Tells the people who read a connection's feed that a read changed it. */
export interface GithubFeedAnnouncement {
  /** Rejects, having told nobody, when who reads the feed can't be looked up. */
  announce(props: {
    connectionId: string;
    outcome: SyncOutcome;
  }): Promise<void>;
}

const liveGithubFeedAnnouncementPropsSchema = z.object({
  liveEvents: z.custom<LiveEventPublisher<WorkspacePersonLiveEvent>>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'memberIds'>>(),
});

/**
 * Sends `github.feed.synced` to each member of the connection's workspace once a read has stored
 * its records, so a PR merged on GitHub stops showing as open on open pages without a reload.
 * Every member reads the workspace's feed, so the event is not only for whoever made the
 * connection, and nobody outside the workspace learns of it. It carries only the connection's
 * id. A read that stored nothing announces nothing.
 */
export class LiveGithubFeedAnnouncement implements GithubFeedAnnouncement {
  private readonly liveEvents: LiveEventPublisher<WorkspacePersonLiveEvent>;
  private readonly workspaces: Pick<WorkspaceRepository, 'memberIds'>;

  constructor(props: z.input<typeof liveGithubFeedAnnouncementPropsSchema>) {
    const parsed = liveGithubFeedAnnouncementPropsSchema.parse(props);
    this.liveEvents = parsed.liveEvents;
    this.workspaces = parsed.workspaces;
  }

  async announce(props: {
    connectionId: string;
    outcome: SyncOutcome;
  }): Promise<void> {
    const { outcome } = props;
    if (outcome.status !== 'synced') {
      return;
    }

    const memberIds = await this.workspaces.memberIds({
      workspaceId: outcome.workspaceId,
    });
    const data = githubFeedSyncedEventSchema.parse({
      connectionId: props.connectionId,
    });
    for (const userId of memberIds) {
      this.liveEvents.publish({
        type: githubFeedSyncedEventType,
        audience: {
          kind: 'person',
          userId,
          workspaceId: outcome.workspaceId,
        },
        data,
      });
    }
  }
}
