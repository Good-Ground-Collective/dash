import { eq, sql } from 'drizzle-orm';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
} from 'vitest';

import { ObjectiveRecordsDatabase } from '#src/objectives/__tests__/support/objective-records-database.ts';
import {
  adaId,
  fixedNow,
  graceId,
  ObjectivesFixtures,
  ownedId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { RecordingObjectiveAttention } from '#src/objectives/__tests__/support/recording-objective-attention.ts';
import {
  objectiveOverlayOrphanTable,
  objectiveOverlayTable,
} from '#src/objectives/repositories/objective-overlays/objective-overlays-table.ts';
import { TrackedObjectiveOrphans } from '#src/objectives/services/objective-orphans/objective-orphans.ts';
import { TrackerRecords } from '#src/objectives/services/tracker-records/tracker-records.ts';

const databaseUrl = inject('databaseUrl');
const day = 86_400_000;
let store: ObjectiveRecordsDatabase | undefined;

class Sweeping {
  readonly attention = new RecordingObjectiveAttention();
  readonly orphans: TrackedObjectiveOrphans;

  constructor() {
    this.orphans = new TrackedObjectiveOrphans({
      orphans: Sweeping.database.orphans,
      attention: this.attention,
    });
  }

  static get database(): ObjectiveRecordsDatabase {
    return ObjectiveRecordsDatabase.required(store);
  }

  static async overlay(props: { userId: string; nodeId: string }) {
    await Sweeping.database.overlays.save({
      userId: props.userId,
      id: props.nodeId,
      changes: { parked: true },
    });
  }

  static async orphanOverlay(props: {
    userId: string;
    nodeId: string;
    orphanedAt: Date;
    keptAt?: Date;
  }) {
    await Sweeping.overlay(props);
    await Sweeping.database.database.orm
      .insert(objectiveOverlayOrphanTable)
      .values({ ...props, keptAt: props.keptAt ?? null });
  }

  static async overlayNodes() {
    const rows = await Sweeping.database.database.orm
      .select({ nodeId: objectiveOverlayTable.nodeId })
      .from(objectiveOverlayTable);
    return rows.map(({ nodeId }) => nodeId).toSorted();
  }

  static async orphanNodes() {
    const rows = await Sweeping.database.database.orm
      .select({ nodeId: objectiveOverlayOrphanTable.nodeId })
      .from(objectiveOverlayOrphanTable);
    return rows.map(({ nodeId }) => nodeId).toSorted();
  }
}

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await ObjectiveRecordsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_objective_orphans',
    });
  }
});

beforeEach(async () => {
  await store?.reset();
});

afterAll(async () => {
  await store?.close();
});

describe.skipIf(databaseUrl === null)('TrackedObjectiveOrphans', () => {
  it('records an orphan with no title or link for an overlay whose node is in no table, and raises attention once', async () => {
    await Sweeping.database.writer.replace({
      connectionId: ownedId,
      records: TrackerRecords.from(ObjectivesFixtures.snapshot()),
      truncated: false,
      droppedKeys: [],
      syncedAt: fixedNow,
    });
    await Sweeping.overlay({ userId: adaId, nodeId: 'PVT_launch' });
    await Sweeping.overlay({ userId: adaId, nodeId: 'T2' });
    await Sweeping.overlay({ userId: adaId, nodeId: 'PVT_gone' });
    await Sweeping.overlay({ userId: graceId, nodeId: 'PVT_gone' });
    const sweeping = new Sweeping();

    const first = await sweeping.orphans.sweep({ now: fixedNow });
    const raisedByFirst = sweeping.attention.raised.length;
    const second = await sweeping.orphans.sweep({ now: fixedNow });

    expect(first).toEqual({ recorded: 2, removed: 0 });
    expect(second).toEqual({ recorded: 0, removed: 0 });
    expect(raisedByFirst).toBe(2);
    expect(sweeping.attention.raised).toEqual(
      expect.arrayContaining([
        { userId: adaId, nodeId: 'PVT_gone', title: null },
        { userId: graceId, nodeId: 'PVT_gone', title: null },
      ]),
    );
    expect(
      await Sweeping.database.database.orm
        .select()
        .from(objectiveOverlayOrphanTable)
        .where(eq(objectiveOverlayOrphanTable.userId, adaId)),
    ).toEqual([
      expect.objectContaining({
        nodeId: 'PVT_gone',
        kind: null,
        title: null,
        url: null,
      }),
    ]);
  });
});

describe.skipIf(databaseUrl === null)(
  'TrackedObjectiveOrphans re-raising',
  () => {
    it('raises every open unkept orphan again, so a raise that failed after a sync is made', async () => {
      await Sweeping.orphanOverlay({
        userId: adaId,
        nodeId: 'open',
        orphanedAt: new Date(fixedNow.getTime() - day),
      });
      await Sweeping.orphanOverlay({
        userId: adaId,
        nodeId: 'kept',
        orphanedAt: new Date(fixedNow.getTime() - day),
        keptAt: fixedNow,
      });
      const sweeping = new Sweeping();

      await sweeping.orphans.sweep({ now: fixedNow });

      expect(sweeping.attention.raised).toEqual([
        { userId: adaId, nodeId: 'open', title: null },
      ]);
    });
  },
);

describe.skipIf(databaseUrl === null)('TrackedObjectiveOrphans removal', () => {
  it('removes the overlay and orphan of an unkept orphan more than 30 days old, leaves one exactly 30 days old, and clears attention', async () => {
    await Sweeping.orphanOverlay({
      userId: adaId,
      nodeId: 'old',
      orphanedAt: new Date(fixedNow.getTime() - 30 * day - 1),
    });
    await Sweeping.orphanOverlay({
      userId: adaId,
      nodeId: 'exact',
      orphanedAt: new Date(fixedNow.getTime() - 30 * day),
    });
    const sweeping = new Sweeping();

    const result = await sweeping.orphans.sweep({ now: fixedNow });

    expect(result.removed).toBe(1);
    expect(await Sweeping.overlayNodes()).toEqual(['exact']);
    expect(await Sweeping.orphanNodes()).toEqual(['exact']);
    expect(sweeping.attention.cleared).toEqual([
      { userId: adaId, nodeId: 'old' },
    ]);
  });

  it('leaves an old orphan whose node is back in a table, and removes one whose node is in none', async () => {
    const old = new Date(fixedNow.getTime() - 45 * day);
    await Sweeping.database.writer.replace({
      connectionId: ownedId,
      records: TrackerRecords.from(ObjectivesFixtures.snapshot()),
      truncated: false,
      droppedKeys: [],
      syncedAt: fixedNow,
    });
    for (const nodeId of ['PVT_launch', 'E1', 'T1', 'PVT_gone']) {
      await Sweeping.orphanOverlay({
        userId: adaId,
        nodeId,
        orphanedAt: old,
      });
    }
    const sweeping = new Sweeping();

    const result = await sweeping.orphans.sweep({ now: fixedNow });

    expect(result.removed).toBe(1);
    expect(await Sweeping.overlayNodes()).toEqual(['E1', 'PVT_launch', 'T1']);
    expect(await Sweeping.orphanNodes()).toEqual(['E1', 'PVT_launch', 'T1']);
    expect(sweeping.attention.cleared).toEqual([
      { userId: adaId, nodeId: 'PVT_gone' },
    ]);
  });

  it('never removes an orphan that was kept', async () => {
    await Sweeping.orphanOverlay({
      userId: adaId,
      nodeId: 'kept',
      orphanedAt: new Date(fixedNow.getTime() - 90 * day),
      keptAt: new Date(fixedNow.getTime() - 60 * day),
    });
    const sweeping = new Sweeping();

    await sweeping.orphans.sweep({ now: fixedNow });

    expect(await Sweeping.overlayNodes()).toEqual(['kept']);
    expect(sweeping.attention.cleared).toEqual([]);
  });
});

describe.skipIf(databaseUrl === null)('objective_overlay_orphan', () => {
  it('rejects an orphan whose kind is neither initiative nor epic', async () => {
    await Sweeping.overlay({ userId: adaId, nodeId: 'PVT_docs' });

    await expect(
      Sweeping.database.database.orm.execute(
        sql`insert into objective_overlay_orphan (user_id, node_id, kind) values (${adaId}, 'PVT_docs', 'ticket')`,
      ),
    ).rejects.toThrow();
  });
});
