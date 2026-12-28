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

import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';
import { ObjectiveRecordsDatabase } from '#src/objectives/__tests__/support/objective-records-database.ts';
import {
  adaId,
  fixedNow,
  ObjectivesFixtures,
  otherWorkspaceId,
  ownedId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import {
  objectiveOverlayOrphanTable,
  objectiveOverlayTable,
} from '#src/objectives/repositories/objective-overlays/objective-overlays-table.ts';
import { TrackedObjectiveOrphans } from '#src/objectives/services/objective-orphans/objective-orphans.ts';
import { TrackerRecords } from '#src/objectives/services/tracker-records/tracker-records.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');
const day = 86_400_000;
const betaId = '10000000-0000-4000-8000-0000000000b7';
const secondBetaId = '10000000-0000-4000-8000-0000000000b8';
let store: ObjectiveRecordsDatabase | undefined;

class Sweeping {
  readonly orphans: TrackedObjectiveOrphans;

  constructor() {
    this.orphans = new TrackedObjectiveOrphans({
      orphans: Sweeping.database.orphans,
    });
  }

  static get database(): ObjectiveRecordsDatabase {
    return ObjectiveRecordsDatabase.required(store);
  }

  static async overlay(props: { workspaceId?: string; nodeId: string }) {
    await Sweeping.database.overlays.save({
      workspaceId: props.workspaceId ?? foundingWorkspaceId,
      userId: adaId,
      id: props.nodeId,
      changes: { parked: true },
    });
  }

  static async orphanOverlay(props: {
    workspaceId?: string;
    nodeId: string;
    orphanedAt: Date;
    keptAt?: Date;
  }) {
    await Sweeping.overlay(props);
    await Sweeping.database.database.system
      .insert(objectiveOverlayOrphanTable)
      .values({
        ...props,
        workspaceId: props.workspaceId ?? foundingWorkspaceId,
        keptAt: props.keptAt ?? null,
      });
  }

  static async replace(connectionId: string) {
    await Sweeping.database.writer.replace({
      workspaceId:
        connectionId === ownedId ? foundingWorkspaceId : otherWorkspaceId,
      connectionId,
      records: TrackerRecords.from(ObjectivesFixtures.snapshot()),
      truncated: false,
      droppedKeys: [],
      syncedAt: fixedNow,
    });
  }

  static async orphanRows() {
    return Sweeping.database.database.system
      .select({
        workspaceId: objectiveOverlayOrphanTable.workspaceId,
        nodeId: objectiveOverlayOrphanTable.nodeId,
      })
      .from(objectiveOverlayOrphanTable);
  }

  static async addOtherConnection(id: string = betaId) {
    await Sweeping.database.addGracesConnection({
      id,
      workspaceId: otherWorkspaceId,
      installationId: id === betaId ? '44' : '45',
    });
  }

  static async overlayNodes() {
    const rows = await Sweeping.database.database.system
      .select({ nodeId: objectiveOverlayTable.nodeId })
      .from(objectiveOverlayTable);
    return rows.map(({ nodeId }) => nodeId).toSorted();
  }

  static async orphanNodes() {
    const rows = await Sweeping.database.database.system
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
  it('records an orphan with no title or link for an overlay whose node is in no table', async () => {
    await Sweeping.database.writer.replace({
      workspaceId: foundingWorkspaceId,
      connectionId: ownedId,
      records: TrackerRecords.from(ObjectivesFixtures.snapshot()),
      truncated: false,
      droppedKeys: [],
      syncedAt: fixedNow,
    });
    await Sweeping.addOtherConnection();
    await Sweeping.overlay({ nodeId: 'PVT_launch' });
    await Sweeping.overlay({ nodeId: 'T2' });
    await Sweeping.overlay({ nodeId: 'PVT_gone' });
    await Sweeping.overlay({
      workspaceId: otherWorkspaceId,
      nodeId: 'PVT_gone',
    });
    const sweeping = new Sweeping();

    const first = await sweeping.orphans.sweep({ now: fixedNow });
    const second = await sweeping.orphans.sweep({ now: fixedNow });

    expect(first).toEqual({ recorded: 2, removed: 0 });
    expect(second).toEqual({ recorded: 0, removed: 0 });
    expect(
      await Sweeping.database.database.system
        .select()
        .from(objectiveOverlayOrphanTable)
        .where(
          eq(objectiveOverlayOrphanTable.workspaceId, foundingWorkspaceId),
        ),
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

describe.skipIf(databaseUrl === null)('TrackedObjectiveOrphans removal', () => {
  it('removes the overlay and orphan of an unkept orphan more than 30 days old, and leaves one exactly 30 days old', async () => {
    await Sweeping.replace(ownedId);
    await Sweeping.orphanOverlay({
      nodeId: 'old',
      orphanedAt: new Date(fixedNow.getTime() - 30 * day - 1),
    });
    await Sweeping.orphanOverlay({
      nodeId: 'exact',
      orphanedAt: new Date(fixedNow.getTime() - 30 * day),
    });
    const sweeping = new Sweeping();

    const result = await sweeping.orphans.sweep({ now: fixedNow });

    expect(result.removed).toBe(1);
    expect(await Sweeping.overlayNodes()).toEqual(['exact']);
    expect(await Sweeping.orphanNodes()).toEqual(['exact']);
  });

  it('leaves an old orphan whose node is back in a table, and removes one whose node is in none', async () => {
    const old = new Date(fixedNow.getTime() - 45 * day);
    await Sweeping.database.writer.replace({
      workspaceId: foundingWorkspaceId,
      connectionId: ownedId,
      records: TrackerRecords.from(ObjectivesFixtures.snapshot()),
      truncated: false,
      droppedKeys: [],
      syncedAt: fixedNow,
    });
    for (const nodeId of ['PVT_launch', 'E1', 'T1', 'PVT_gone']) {
      await Sweeping.orphanOverlay({
        nodeId,
        orphanedAt: old,
      });
    }
    const sweeping = new Sweeping();

    const result = await sweeping.orphans.sweep({ now: fixedNow });

    expect(result.removed).toBe(1);
    expect(await Sweeping.overlayNodes()).toEqual(['E1', 'PVT_launch', 'T1']);
    expect(await Sweeping.orphanNodes()).toEqual(['E1', 'PVT_launch', 'T1']);
  });

  it('never removes an orphan that was kept', async () => {
    await Sweeping.orphanOverlay({
      nodeId: 'kept',
      orphanedAt: new Date(fixedNow.getTime() - 90 * day),
      keptAt: new Date(fixedNow.getTime() - 60 * day),
    });
    const sweeping = new Sweeping();

    await sweeping.orphans.sweep({ now: fixedNow });

    expect(await Sweeping.overlayNodes()).toEqual(['kept']);
  });
});

describe.skipIf(databaseUrl === null)(
  'TrackedObjectiveOrphans per workspace',
  () => {
    it('orphans another workspace’s overlay though this workspace’s connection holds the node', async () => {
      await Sweeping.addOtherConnection();
      await Sweeping.replace(ownedId);
      await Sweeping.overlay({ nodeId: 'PVT_launch' });
      await Sweeping.overlay({
        workspaceId: otherWorkspaceId,
        nodeId: 'PVT_launch',
      });

      await new Sweeping().orphans.sweep({ now: fixedNow });

      expect(await Sweeping.orphanRows()).toEqual([
        { workspaceId: otherWorkspaceId, nodeId: 'PVT_launch' },
      ]);
    });

    it('records no orphan when another connection of the workspace holds the node', async () => {
      await Sweeping.addOtherConnection();
      await Sweeping.addOtherConnection(secondBetaId);
      await Sweeping.replace(secondBetaId);
      await Sweeping.overlay({
        workspaceId: otherWorkspaceId,
        nodeId: 'PVT_launch',
      });

      await new Sweeping().orphans.sweep({ now: fixedNow });

      expect(await Sweeping.orphanRows()).toEqual([]);
    });

    it('records no orphan while a failing or suspended connection still holds the node', async () => {
      await Sweeping.replace(ownedId);
      await Sweeping.database.writer.recordFailure({
        workspaceId: foundingWorkspaceId,
        connectionId: ownedId,
        error: 'Reading the tracker failed.',
        attemptedAt: new Date(fixedNow.getTime() + day),
      });
      await Sweeping.database.database.system
        .update(connectionTable)
        .set({ suspended: true })
        .where(eq(connectionTable.id, ownedId));
      await Sweeping.overlay({ nodeId: 'PVT_launch' });

      await new Sweeping().orphans.sweep({ now: fixedNow });

      expect(await Sweeping.orphanRows()).toEqual([]);
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'TrackedObjectiveOrphans removal per workspace',
  () => {
    it('waits to remove an orphan while a connection of its workspace has never been read', async () => {
      await Sweeping.replace(ownedId);
      await Sweeping.addOtherConnection();
      await Sweeping.database.writer.recordFailure({
        workspaceId: otherWorkspaceId,
        connectionId: betaId,
        error: 'Reading the tracker failed.',
        attemptedAt: fixedNow,
      });
      const orphanedAt = new Date(fixedNow.getTime() - 45 * day);
      await Sweeping.orphanOverlay({ nodeId: 'ours', orphanedAt });
      await Sweeping.orphanOverlay({
        workspaceId: otherWorkspaceId,
        nodeId: 'theirs',
        orphanedAt,
      });
      const sweeping = new Sweeping();

      const waiting = await sweeping.orphans.sweep({ now: fixedNow });
      const held = await Sweeping.overlayNodes();
      await Sweeping.replace(betaId);
      const read = await sweeping.orphans.sweep({ now: fixedNow });

      expect([waiting.removed, read.removed]).toEqual([1, 1]);
      expect(held).toEqual(['theirs']);
      expect(await Sweeping.overlayNodes()).toEqual([]);
    });
  },
);

describe.skipIf(databaseUrl === null)('objective_overlay_orphan', () => {
  it('rejects an orphan whose kind is neither initiative nor epic', async () => {
    await Sweeping.overlay({ nodeId: 'PVT_docs' });

    await expect(
      Sweeping.database.database.system.execute(
        sql`insert into objective_overlay_orphan (workspace_id, node_id, kind) values (${foundingWorkspaceId}, 'PVT_docs', 'ticket')`,
      ),
    ).rejects.toThrow();
  });
});
