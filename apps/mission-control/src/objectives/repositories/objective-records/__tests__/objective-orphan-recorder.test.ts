import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
} from 'vitest';

import { InMemoryObjectiveRecords } from '#src/objectives/__tests__/support/in-memory-objectives.ts';
import { ObjectiveRecordsDatabase } from '#src/objectives/__tests__/support/objective-records-database.ts';
import {
  fixedNow,
  graceId,
  ObjectivesFixtures,
  otherWorkspaceId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { StoredRecords } from '#src/objectives/__tests__/support/stored-records.ts';
import { TrackerRecords } from '#src/objectives/services/tracker-records/tracker-records.ts';

const databaseUrl = inject('databaseUrl');
const betaId = '10000000-0000-4000-8000-0000000000b7';
const later = new Date(fixedNow.getTime() + 15 * 60_000);
const records = TrackerRecords.from(ObjectivesFixtures.snapshot());
const afterLater = new Date(later.getTime() + 60_000);
let store: ObjectiveRecordsDatabase | undefined;

const stored = {
  get database(): ObjectiveRecordsDatabase {
    return ObjectiveRecordsDatabase.required(store);
  },
  get records(): StoredRecords {
    return new StoredRecords({ database: stored.database });
  },
};

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await ObjectiveRecordsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_objective_orphan_recorder',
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
  'ObjectiveOrphanRecorder across workspaces',
  () => {
    beforeEach(async () => {
      await stored.database.addGracesConnection({
        id: betaId,
        workspaceId: otherWorkspaceId,
      });
      await stored.records.replace(records, fixedNow);
      await stored.records.replace(records, fixedNow, betaId);
      await stored.records.saveParked('PVT_docs');
      await stored.database.overlays.save({
        workspaceId: otherWorkspaceId,
        userId: graceId,
        id: 'PVT_docs',
        changes: { parked: true },
      });
    });

    it('records an orphan only for the pruning connection’s workspace, though another holds the node', async () => {
      await stored.records.replace(
        InMemoryObjectiveRecords.empty(),
        later,
        betaId,
      );

      expect(await stored.records.orphans()).toEqual([
        expect.objectContaining({
          workspaceId: otherWorkspaceId,
          updatedBy: graceId,
          nodeId: 'PVT_docs',
        }),
      ]);
    });

    it('leaves another workspace’s orphan when this workspace’s sync reports the node', async () => {
      await stored.records.replace(
        InMemoryObjectiveRecords.empty(),
        later,
        betaId,
      );

      await stored.records.replace(records, afterLater);

      expect(await stored.records.orphans()).toEqual([
        expect.objectContaining({ workspaceId: otherWorkspaceId }),
      ]);
    });
  },
);
