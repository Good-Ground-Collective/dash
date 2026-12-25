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
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const later = new Date('2026-11-26T12:30:00.000Z');
const synced = {
  status: 'synced',
  workspaceId: foundingWorkspaceId,
} as const;
const failed = {
  status: 'failed',
  error: 'secret request details',
  workspaceId: foundingWorkspaceId,
} as const;

const announcingPropsSchema = z.object({
  connectedBy: z.string().nullable().default(adaId),
  provider: z.string().default('github'),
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
      ending: synced,
    });

    expect(announcing.published).toEqual([
      {
        type: 'objectives.synced',
        audience: { kind: 'workspace', workspaceId: foundingWorkspaceId },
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

  it.each([
    { status: 'skipped' },
    { status: 'stale', workspaceId: foundingWorkspaceId },
    failed,
  ] as const)(
    'tells only the owner about a $status read, with the stored error',
    async (ending) => {
      const announcing = new Announcing();
      await announcing.failedRead();

      await announcing.announcer.announce({
        connectionId: ownedId,
        ending,
      });

      expect(announcing.published).toEqual([
        expect.objectContaining({
          audience: { kind: 'person', userId: adaId },
          data: expect.objectContaining({
            status: ending.status,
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
      ending: { status: 'skipped' },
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
      ending: failed,
    });

    expect(announcing.published).toEqual([]);
  });

  it('still tells every browser about a synced read of a connection nobody owns', async () => {
    const announcing = new Announcing({ connectedBy: null });

    await announcing.announcer.announce({
      connectionId: ownedId,
      ending: synced,
    });

    expect(announcing.published.map(({ type }) => type)).toEqual([
      'objectives.synced',
    ]);
  });

  it('still tells every browser about a synced read of a missing connection', async () => {
    const announcing = new Announcing();

    await announcing.announcer.announce({
      connectionId: '10000000-0000-4000-8000-000000000999',
      ending: synced,
    });

    expect(announcing.published.map(({ type }) => type)).toEqual([
      'objectives.synced',
    ]);
  });
});

describe('LiveObjectiveSyncAnnouncer failures', () => {
  it('says a failed read with no stored error failed', async () => {
    const announcing = new Announcing();

    await announcing.announcer.announce({
      connectionId: ownedId,
      ending: failed,
    });

    expect(announcing.published[0]?.data).toMatchObject({
      status: 'failed',
      message: 'Reading the tracker failed. Dash tries again at the next sync.',
    });
  });

  it.each([
    [
      'github',
      'Reading the tracker failed. Dash tries again at the next sync.',
    ],
    ['jira', 'Reading Jira failed. Dash tries again at the next sync.'],
  ])(
    'never shows an earlier read’s error for an abandoned %s read',
    async (provider, message) => {
      const announcing = new Announcing({ provider });
      await announcing.records.recordFailure({
        connectionId: ownedId,
        error: 'Your Projects token was rejected.',
        attemptedAt: fixedNow,
      });

      await announcing.announcer.announce({
        connectionId: ownedId,
        ending: { status: 'abandoned' },
      });

      expect(announcing.published[0]?.data).toMatchObject({
        status: 'failed',
        message,
      });
    },
  );

  it('publishes a synced read once when its first announcement fails', async () => {
    const announcing = new Announcing();
    vi.spyOn(announcing.records, 'stateOf').mockRejectedValueOnce(
      new Error('database down'),
    );
    const read = { connectionId: ownedId, ending: synced };

    await expect(announcing.announcer.announce(read)).rejects.toThrow(
      'database down',
    );
    await announcing.announcer.announce(read);

    expect(
      announcing.published.filter(({ type }) => type === 'objectives.synced'),
    ).toHaveLength(1);
  });
});
