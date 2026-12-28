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
  otherWorkspaceId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { objectiveOverlayOrphanTable } from '#src/objectives/repositories/objective-overlays/objective-overlays-table.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');
const byGrace = { workspaceId: foundingWorkspaceId, userId: graceId };
let store: ObjectiveRecordsDatabase | undefined;

class Orphaned {
  static get database(): ObjectiveRecordsDatabase {
    return ObjectiveRecordsDatabase.required(store);
  }

  static async add(props: {
    workspaceId?: string;
    nodeId: string;
    title?: string;
    orphanedAt?: Date;
  }) {
    const workspaceId = props.workspaceId ?? foundingWorkspaceId;
    await Orphaned.database.overlays.save({
      workspaceId,
      userId: adaId,
      id: props.nodeId,
      changes: { parked: true, priority: 'P2', manualProgress: 30 },
    });
    await Orphaned.database.database.system
      .insert(objectiveOverlayOrphanTable)
      .values({
        workspaceId,
        nodeId: props.nodeId,
        title: props.title ?? null,
        kind: props.title === undefined ? null : 'epic',
        orphanedAt: props.orphanedAt ?? new Date(),
      });
  }

  static async overlayIds(workspaceId: string = foundingWorkspaceId) {
    const overlays = await Orphaned.database.overlays.listFor({ workspaceId });
    return [...overlays.keys()];
  }

  static async listed(workspaceId: string = foundingWorkspaceId) {
    return Orphaned.database.orphans.listFor({ workspaceId });
  }

  static async addOtherWorkspace(): Promise<void> {
    await Orphaned.database.addGracesConnection({
      id: '10000000-0000-4000-8000-0000000000b7',
      workspaceId: otherWorkspaceId,
    });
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
    it('lists only the workspace’s orphans, newest first, with what each overlay holds', async () => {
      await Orphaned.addOtherWorkspace();
      await Orphaned.add({
        nodeId: 'older',
        title: 'Older',
        orphanedAt: new Date('2026-11-01T00:00:00.000Z'),
      });
      await Orphaned.add({
        nodeId: 'newer',
        orphanedAt: new Date('2026-11-10T00:00:00.000Z'),
      });
      await Orphaned.add({ workspaceId: otherWorkspaceId, nodeId: 'theirs' });

      const orphans = await Orphaned.listed();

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

    it('keeps an orphan for its workspace only, and records who kept it', async () => {
      await Orphaned.add({ nodeId: 'gone' });

      const elsewhere = await Orphaned.database.orphans.keep({
        workspaceId: otherWorkspaceId,
        userId: graceId,
        nodeId: 'gone',
      });
      const here = await Orphaned.database.orphans.keep({
        workspaceId: foundingWorkspaceId,
        userId: graceId,
        nodeId: 'gone',
      });

      expect([elsewhere, here]).toEqual([false, true]);
      expect((await Orphaned.listed())[0]?.kept).toBe(true);
      expect(
        await Orphaned.database.database.system
          .select({ updatedBy: objectiveOverlayOrphanTable.updatedBy })
          .from(objectiveOverlayOrphanTable),
      ).toEqual([{ updatedBy: graceId }]);
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleObjectiveOrphanRepository resolving',
  () => {
    it('discards the overlay with the orphan', async () => {
      await Orphaned.add({ nodeId: 'gone' });

      const discarded = await Orphaned.database.orphans.discard({
        workspaceId: foundingWorkspaceId,
        nodeId: 'gone',
      });

      expect(discarded).toBe(true);
      expect(await Orphaned.overlayIds()).toEqual([]);
      expect(await Orphaned.listed()).toEqual([]);
    });

    it('moves the overlay to a target without one, and refuses a target that has one', async () => {
      await Orphaned.add({ nodeId: 'gone' });
      const fields = {
        parked: true,
        manualProgress: 30,
        priority: 'P2',
        dueDate: null,
      } as const;

      const moved = await Orphaned.database.orphans.moveOverlay({
        ...byGrace,
        nodeId: 'gone',
        targetNodeId: 'target',
        fields,
      });
      await Orphaned.add({ nodeId: 'second' });
      const refused = await Orphaned.database.orphans.moveOverlay({
        ...byGrace,
        nodeId: 'second',
        targetNodeId: 'target',
        fields,
      });

      expect(moved).toEqual({ id: 'target', ...fields });
      expect(refused).toBe('occupied');
      expect((await Orphaned.overlayIds()).toSorted()).toEqual([
        'second',
        'target',
      ]);
      expect((await Orphaned.listed()).map(({ id }) => id)).toEqual(['second']);
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleObjectiveOrphanRepository resolving an orphan that is gone',
  () => {
    it('changes nothing and reports not-found for an orphan that has no row', async () => {
      await Orphaned.database.overlays.save({
        workspaceId: foundingWorkspaceId,
        userId: adaId,
        id: 'stray',
        changes: { parked: true },
      });
      const here = { ...byGrace, nodeId: 'stray' };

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
      expect(await Orphaned.overlayIds()).toEqual(['stray']);
    });

    it('lands one of two concurrent moves of an orphan to different targets', async () => {
      await Orphaned.add({ nodeId: 'gone' });
      const fields = {
        parked: true,
        manualProgress: 30,
        priority: 'P2',
        dueDate: null,
      } as const;

      const results = await Promise.all(
        ['first', 'second'].map(async (targetNodeId) =>
          Orphaned.database.orphans.moveOverlay({
            ...byGrace,
            nodeId: 'gone',
            targetNodeId,
            fields,
          }),
        ),
      );

      expect(results.filter((result) => result === 'gone')).toHaveLength(1);
      expect(await Orphaned.overlayIds()).toHaveLength(1);
      expect(await Orphaned.listed()).toEqual([]);
    });
  },
);
