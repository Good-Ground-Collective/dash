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
  graceId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { objectiveOverlayOrphanTable } from '#src/objectives/repositories/objective-overlays/objective-overlays-table.ts';

const databaseUrl = inject('databaseUrl');
let store: ObjectiveRecordsDatabase | undefined;

class Orphaned {
  static get database(): ObjectiveRecordsDatabase {
    return ObjectiveRecordsDatabase.required(store);
  }

  static async add(props: {
    userId: string;
    nodeId: string;
    title?: string;
    orphanedAt?: Date;
  }) {
    await Orphaned.database.overlays.save({
      userId: props.userId,
      id: props.nodeId,
      changes: { parked: true, priority: 'P2', manualProgress: 30 },
    });
    await Orphaned.database.database.orm
      .insert(objectiveOverlayOrphanTable)
      .values({
        userId: props.userId,
        nodeId: props.nodeId,
        title: props.title ?? null,
        kind: props.title === undefined ? null : 'epic',
        orphanedAt: props.orphanedAt ?? new Date(),
      });
  }

  static async overlayIds(userId: string) {
    return [...(await Orphaned.database.overlays.listFor({ userId })).keys()];
  }
}

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await ObjectiveRecordsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_objective_orphan_repository',
    });
  }
});

beforeEach(async () => {
  await store?.reset();
});

afterAll(async () => {
  await store?.close();
});

describe.skipIf(databaseUrl === null)(
  'DrizzleObjectiveOrphanRepository',
  () => {
    it('lists only the person’s orphans, newest first, with what each overlay holds', async () => {
      await Orphaned.add({
        userId: adaId,
        nodeId: 'older',
        title: 'Older',
        orphanedAt: new Date('2026-11-01T00:00:00.000Z'),
      });
      await Orphaned.add({
        userId: adaId,
        nodeId: 'newer',
        orphanedAt: new Date('2026-11-10T00:00:00.000Z'),
      });
      await Orphaned.add({ userId: graceId, nodeId: 'hers' });

      const orphans = await Orphaned.database.orphans.listFor({
        userId: adaId,
      });

      expect(orphans.map(({ id }) => id)).toEqual(['newer', 'older']);
      expect(orphans[1]).toEqual({
        id: 'older',
        kind: 'epic',
        title: 'Older',
        url: null,
        orphanedAt: '2026-11-01T00:00:00.000Z',
        kept: false,
        overlay: {
          parked: true,
          manualProgress: 30,
          priority: 'P2',
          dueDate: null,
        },
      });
    });

    it('keeps an orphan for its owner only', async () => {
      await Orphaned.add({ userId: adaId, nodeId: 'gone' });

      const byGrace = await Orphaned.database.orphans.keep({
        userId: graceId,
        nodeId: 'gone',
      });
      const byAda = await Orphaned.database.orphans.keep({
        userId: adaId,
        nodeId: 'gone',
      });

      expect([byGrace, byAda]).toEqual([false, true]);
      expect(
        (await Orphaned.database.orphans.listFor({ userId: adaId }))[0]?.kept,
      ).toBe(true);
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleObjectiveOrphanRepository resolving',
  () => {
    it('discards the overlay with the orphan', async () => {
      await Orphaned.add({ userId: adaId, nodeId: 'gone' });

      const discarded = await Orphaned.database.orphans.discard({
        userId: adaId,
        nodeId: 'gone',
      });

      expect(discarded).toBe(true);
      expect(await Orphaned.overlayIds(adaId)).toEqual([]);
      expect(
        await Orphaned.database.orphans.listFor({ userId: adaId }),
      ).toEqual([]);
    });

    it('moves the overlay to a target without one, and refuses a target that has one', async () => {
      await Orphaned.add({ userId: adaId, nodeId: 'gone' });
      const fields = {
        parked: true,
        manualProgress: 30,
        priority: 'P2',
        dueDate: null,
      } as const;

      const moved = await Orphaned.database.orphans.moveOverlay({
        userId: adaId,
        nodeId: 'gone',
        targetNodeId: 'target',
        fields,
      });
      await Orphaned.add({ userId: adaId, nodeId: 'second' });
      const refused = await Orphaned.database.orphans.moveOverlay({
        userId: adaId,
        nodeId: 'second',
        targetNodeId: 'target',
        fields,
      });

      expect(moved).toEqual({ id: 'target', ...fields });
      expect(refused).toBe('occupied');
      expect((await Orphaned.overlayIds(adaId)).toSorted()).toEqual([
        'second',
        'target',
      ]);
      expect(
        (await Orphaned.database.orphans.listFor({ userId: adaId })).map(
          ({ id }) => id,
        ),
      ).toEqual(['second']);
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleObjectiveOrphanRepository resolving an orphan that is gone',
  () => {
    it('changes nothing and reports not-found for an orphan that has no row', async () => {
      await Orphaned.database.overlays.save({
        userId: adaId,
        id: 'stray',
        changes: { parked: true },
      });
      const here = { userId: adaId, nodeId: 'stray' };

      const results = [
        await Orphaned.database.orphans.keep(here),
        await Orphaned.database.orphans.discard(here),
        await Orphaned.database.orphans.moveOverlay({
          ...here,
          targetNodeId: 'target',
          fields: {
            parked: true,
            manualProgress: null,
            priority: null,
            dueDate: null,
          },
        }),
      ];

      expect(results).toEqual([false, false, 'gone']);
      expect(await Orphaned.overlayIds(adaId)).toEqual(['stray']);
    });

    it('lands one of two concurrent moves of an orphan to different targets', async () => {
      await Orphaned.add({ userId: adaId, nodeId: 'gone' });
      const fields = {
        parked: true,
        manualProgress: 30,
        priority: 'P2',
        dueDate: null,
      } as const;

      const results = await Promise.all(
        ['first', 'second'].map(async (targetNodeId) =>
          Orphaned.database.orphans.moveOverlay({
            userId: adaId,
            nodeId: 'gone',
            targetNodeId,
            fields,
          }),
        ),
      );

      expect(results.filter((result) => result === 'gone')).toHaveLength(1);
      expect(await Orphaned.overlayIds(adaId)).toHaveLength(1);
      expect(
        await Orphaned.database.orphans.listFor({ userId: adaId }),
      ).toEqual([]);
    });
  },
);
