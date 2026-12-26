import { describe, expect, it } from 'vitest';

import {
  adaId,
  graceId,
  ownedId,
} from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import { githubFeedSyncedEventType } from '#src/github-feed/contracts/github-feed-live-events.ts';
import { LiveGithubFeedAnnouncement } from '#src/github-feed/services/github-feed-announcement/github-feed-announcement.ts';
import type { SyncOutcome } from '#src/github-feed/services/github-reconcile/github-reconcile.ts';
import type { LiveEvent } from '#src/live/contracts/live-event.ts';
import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { InMemoryWorkspaces } from '#src/workspaces/__tests__/support/in-memory-workspaces.ts';

const formerId = '00000000-0000-4000-8000-0000000000f1';
const strangerId = '00000000-0000-4000-8000-0000000000f2';
const elsewhere = '00000000-0000-4000-8000-0000000000b0';

class Announcing {
  /** Ada and Grace are in the founding workspace and a stranger is in another one. */
  static async announce(outcome: SyncOutcome): Promise<LiveEvent[]> {
    const liveEvents = new InProcessLiveEvents();
    const published: LiveEvent[] = [];
    liveEvents.subscribe((event) => published.push(event));
    const workspaces = new InMemoryWorkspaces();
    for (const [userId, workspaceId] of [
      [adaId, foundingWorkspaceId],
      [graceId, foundingWorkspaceId],
      [strangerId, elsewhere],
    ] as const) {
      await workspaces.addMember({ workspaceId, userId, role: 'member' });
    }

    await new LiveGithubFeedAnnouncement({ liveEvents, workspaces }).announce({
      connectionId: ownedId,
      outcome,
    });

    return published;
  }
}

describe('LiveGithubFeedAnnouncement', () => {
  it.each([
    ['a member made', adaId],
    ['someone no longer a member made', formerId],
    ['no person made', null],
  ])(
    'tells each member of the workspace, and nobody else, that the feed of a connection %s was read',
    async (_name, connectedBy) => {
      const published = await Announcing.announce({
        status: 'synced',
        connectedBy,
        workspaceId: foundingWorkspaceId,
      });

      expect(published).toEqual(
        [adaId, graceId].map((userId) => ({
          type: githubFeedSyncedEventType,
          audience: {
            kind: 'person',
            userId,
            workspaceId: foundingWorkspaceId,
          },
          data: { connectionId: ownedId },
        })),
      );
    },
  );

  it.each<SyncOutcome>([
    { status: 'stale' },
    { status: 'skipped' },
    { status: 'failed', error: 'GitHub is down' },
  ])('announces nothing for a read that ended $status', async (outcome) => {
    expect(await Announcing.announce(outcome)).toEqual([]);
  });
});
