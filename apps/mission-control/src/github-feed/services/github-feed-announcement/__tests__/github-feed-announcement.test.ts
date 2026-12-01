import { describe, expect, it } from 'vitest';

import {
  adaId,
  ownedId,
} from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import { githubFeedSyncedEventType } from '#src/github-feed/contracts/github-feed-live-events.ts';
import { LiveGithubFeedAnnouncement } from '#src/github-feed/services/github-feed-announcement/github-feed-announcement.ts';
import type { SyncOutcome } from '#src/github-feed/services/github-reconcile/github-reconcile.ts';
import type { LiveEvent } from '#src/live/contracts/live-event.ts';
import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';

class Announcing {
  static announce(outcome: SyncOutcome): LiveEvent[] {
    const liveEvents = new InProcessLiveEvents();
    const published: LiveEvent[] = [];
    liveEvents.subscribe((event) => published.push(event));

    new LiveGithubFeedAnnouncement({ liveEvents }).announce({
      connectionId: ownedId,
      outcome,
    });

    return published;
  }
}

describe('LiveGithubFeedAnnouncement', () => {
  it('tells the person who made the connection that its feed was read', () => {
    const published = Announcing.announce({
      status: 'synced',
      connectedBy: adaId,
    });

    expect(published).toEqual([
      {
        type: githubFeedSyncedEventType,
        audience: { kind: 'person', userId: adaId },
        data: { connectionId: ownedId },
      },
    ]);
  });

  it.each<SyncOutcome>([
    { status: 'stale' },
    { status: 'skipped' },
    { status: 'failed', error: 'GitHub is down' },
  ])('announces nothing for a read that ended $status', (outcome) => {
    expect(Announcing.announce(outcome)).toEqual([]);
  });

  it('announces nothing for a connection no person made', () => {
    expect(
      Announcing.announce({ status: 'synced', connectedBy: null }),
    ).toEqual([]);
  });
});
