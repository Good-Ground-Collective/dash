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
  ObjectivesFixtures,
  ownedId,
  personalId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { objectiveOverlayOrphanTable } from '#src/objectives/repositories/objective-overlays/objective-overlays-table.ts';
import { TrackerRecords } from '#src/objectives/services/tracker-records/tracker-records.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');
let store: ObjectiveRecordsDatabase | undefined;

class OrphanRemoval {
  static get database(): ObjectiveRecordsDatabase {
    return ObjectiveRecordsDatabase.required(store);
  }

  static async addOrphan(): Promise<void> {
    await OrphanRemoval.database.overlays.save({
      workspaceId: foundingWorkspaceId,
      userId: adaId,
      id: 'gone',
      changes: { parked: true },
    });
    await OrphanRemoval.database.database.system
      .insert(objectiveOverlayOrphanTable)
      .values({
        workspaceId: foundingWorkspaceId,
        nodeId: 'gone',
        orphanedAt: new Date('2026-01-01T00:00:00.000Z'),
      });
  }

  static async read(connectionId: string): Promise<void> {
    await OrphanRemoval.database.writer.replace({
      workspaceId: foundingWorkspaceId,
      connectionId,
      records: TrackerRecords.from(ObjectivesFixtures.snapshot()),
      truncated: false,
      droppedKeys: [],
      syncedAt: fixedNow,
    });
  }

  static async removed(): Promise<string[]> {
    const removed = await OrphanRemoval.database.orphans.removeUnkept({
      orphanedBefore: fixedNow,
    });
    return removed.map(({ nodeId }) => nodeId);
  }
}

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await ObjectiveRecordsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_orphan_conditions',
    });
  }
});

beforeEach(async () => {
  await store?.reset();
});

afterAll(async () => {
  await store?.close();
});

describe.skipIf(databaseUrl === null)('OrphanConditions', () => {
  it('waits for a connection Dash can read and has not tried yet', async () => {
    await OrphanRemoval.addOrphan();

    expect(await OrphanRemoval.removed()).toEqual([]);
  });

  it('does not wait for a connection Dash cannot read and never tried', async () => {
    await OrphanRemoval.read(ownedId);
    await OrphanRemoval.database.addPersonalConnection();
    await OrphanRemoval.addOrphan();

    expect(await OrphanRemoval.removed()).toEqual(['gone']);
  });

  it('waits for a connection Dash tried and never read, though it cannot read it now', async () => {
    await OrphanRemoval.read(ownedId);
    await OrphanRemoval.database.addPersonalConnection();
    await OrphanRemoval.database.writer.recordFailure({
      workspaceId: foundingWorkspaceId,
      connectionId: personalId,
      error: 'Reading the tracker failed.',
      attemptedAt: fixedNow,
    });
    await OrphanRemoval.addOrphan();

    expect(await OrphanRemoval.removed()).toEqual([]);
  });
});
