import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { InMemoryRateLimitPauses } from '#src/connections/__tests__/support/in-memory-rate-limit-pauses.ts';
import type { LiveEvent } from '#src/live/contracts/live-event.ts';
import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';
import { InMemoryObjectiveRecords } from '#src/objectives/__tests__/support/in-memory-objectives.ts';
import {
  adaId,
  fixedNow,
  ObjectivesFixtures,
  ownedId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { LiveObjectiveSyncAnnouncer } from '#src/objectives/services/objective-sync-announcer/objective-sync-announcer.ts';

const later = new Date('2026-11-26T12:30:00.000Z');

const announcingPropsSchema = z.object({
  connectedBy: z.string().nullable().default(adaId),
});

class Announcing {
  readonly records: InMemoryObjectiveRecords;
  readonly pauses = new InMemoryRateLimitPauses();
  readonly published: LiveEvent[] = [];
  readonly announcer: LiveObjectiveSyncAnnouncer;

  constructor(props: z.input<typeof announcingPropsSchema> = {}) {
    this.records = new InMemoryObjectiveRecords().add(
      ObjectivesFixtures.target(announcingPropsSchema.parse(props)),
    );
    const liveEvents = new InProcessLiveEvents();
    liveEvents.subscribe((event) => this.published.push(event));
    this.announcer = new LiveObjectiveSyncAnnouncer({
      liveEvents,
      syncStates: this.records,
      pauses: this.pauses,
    });
  }

  async failedRead(): Promise<void> {
    await this.records.recordFailure({
      connectionId: ownedId,
      error: 'Reading the tracker failed.',
      attemptedAt: fixedNow,
    });
  }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: fixedNow });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('LiveObjectiveSyncAnnouncer', () => {
  it('tells every browser and the owner about a synced read', async () => {
    const announcing = new Announcing();

    await announcing.announcer.announce({
      connectionId: ownedId,
      status: 'synced',
    });

    expect(announcing.published).toEqual([
      {
        type: 'objectives.synced',
        audience: { kind: 'workspace' },
        data: { connectionId: ownedId },
      },
      {
        type: 'objectives.sync.finished',
        audience: { kind: 'person', userId: adaId },
        data: {
          connectionId: ownedId,
          status: 'synced',
          message: null,
          finishedAt: fixedNow.toISOString(),
        },
      },
    ]);
  });

  it.each(['skipped', 'stale', 'failed'] as const)(
    'tells only the owner about a %s read, with the stored error',
    async (status) => {
      const announcing = new Announcing();
      await announcing.failedRead();

      await announcing.announcer.announce({ connectionId: ownedId, status });

      expect(announcing.published).toEqual([
        expect.objectContaining({
          audience: { kind: 'person', userId: adaId },
          data: expect.objectContaining({
            status,
            message: 'Reading the tracker failed.',
          }),
        }),
      ]);
    },
  );
});

describe('LiveObjectiveSyncAnnouncer pauses and owners', () => {
  it('says when reads resume after a skip for a pause another read hit', async () => {
    const announcing = new Announcing();
    await announcing.pauses.pause({ connectionId: ownedId, until: later });

    await announcing.announcer.announce({
      connectionId: ownedId,
      status: 'skipped',
    });

    expect(announcing.published[0]?.data).toMatchObject({
      message:
        'GitHub’s rate limit for this connection is used up; Dash reads again after 12:30 UTC.',
    });
  });

  it('publishes no finish event for a connection nobody owns', async () => {
    const announcing = new Announcing({ connectedBy: null });

    await announcing.announcer.announce({
      connectionId: ownedId,
      status: 'failed',
    });

    expect(announcing.published).toEqual([]);
  });
});
