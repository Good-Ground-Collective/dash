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
  ObjectivesFixtures,
  ownedId,
  otherWorkspaceId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { StoredRecords } from '#src/objectives/__tests__/support/stored-records.ts';
import { TrackerRecords } from '#src/objectives/services/tracker-records/tracker-records.ts';

const databaseUrl = inject('databaseUrl');
let store: ObjectiveRecordsDatabase | undefined;

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await ObjectiveRecordsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_objective_reader_workspaces',
    });
  }
});

beforeEach(async () => {
  await store?.reset();
});

afterAll(async () => {
  await store?.close();
});

const gracesId = '10000000-0000-4000-8000-000000000003';
const records = TrackerRecords.from(ObjectivesFixtures.snapshot());
const launch = 'PVT_launch';

/** Ada's read connection in the founding workspace beside Grace's in `workspaceId`. */
class TwoConnections {
  static async stored(workspaceId: string) {
    const database = ObjectiveRecordsDatabase.required(store);
    await database.addGracesConnection({ id: gracesId, workspaceId });
    const stored = new StoredRecords({ database });
    await stored.replace(records, fixedNow);
    return { database, stored };
  }
}

describe.skipIf(databaseUrl === null)(
  'DrizzleObjectiveRecordReader workspaces',
  () => {
    it('reads the connections of one workspace, whoever added them', async () => {
      const { database, stored } =
        await TwoConnections.stored(foundingWorkspaceId);
      await stored.replace(records, fixedNow, gracesId);

      const read = await database.reader.recordsFor({
        workspaceId: foundingWorkspaceId,
      });

      expect(read.map(({ accountLogin }) => accountLogin)).toEqual([
        'acme',
        'beta',
      ]);
    });

    it('reads nothing of another workspace’s connections', async () => {
      const { database, stored } =
        await TwoConnections.stored(otherWorkspaceId);
      const empty = InMemoryObjectiveRecords.empty();
      await stored.replace(empty, fixedNow, gracesId);
      const theirs = { workspaceId: otherWorkspaceId };

      const listed = await database.reader.recordsFor(theirs);

      expect(listed.map(({ connectionId }) => connectionId)).toEqual([
        gracesId,
      ]);
      expect(listed[0]?.records.epics).toEqual([]);
      expect(
        (await database.reader.placementsFor(theirs))[0]?.records.epics,
      ).toEqual([]);
      expect(
        await database.reader.detailFor({ ...theirs, nodeId: launch }),
      ).toBeNull();
      expect(
        await database.reader.syncTargets({
          providers: ['github'],
          ...theirs,
          limit: 10,
        }),
      ).toMatchObject([{ connectionId: gracesId }]);
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleObjectiveRecordReader copies of one objective',
  () => {
    it('takes an objective two connections hold from the one whose last read worked', async () => {
      const { database, stored } =
        await TwoConnections.stored(foundingWorkspaceId);
      await stored.replace(
        {
          ...records,
          details: records.details.map((detail) => ({
            ...detail,
            description: 'Fresh',
          })),
        },
        fixedNow,
        gracesId,
      );
      await database.writer.recordFailure({
        workspaceId: foundingWorkspaceId,
        connectionId: ownedId,
        error: 'Reading the tracker failed.',
        attemptedAt: fixedNow,
      });
      const founding = { workspaceId: foundingWorkspaceId };

      const listed = await database.reader.recordsFor(founding);
      const placed = await database.reader.placementsFor(founding);

      expect(
        listed.map(({ connectionId, records: held }) => [
          connectionId,
          held.initiatives.length,
          held.epics.length,
          held.activity.length,
        ]),
      ).toEqual([
        [gracesId, 4, 3, records.activity.length],
        [ownedId, 0, 0, 0],
      ]);
      expect(placed.map(({ connectionId }) => connectionId)).toEqual([
        gracesId,
        ownedId,
      ]);
      expect(
        await database.reader.detailFor({ ...founding, nodeId: launch }),
      ).toMatchObject({ description: 'Fresh' });
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleObjectiveRecordReader Jira site records',
  () => {
    const siteId = '10000000-0000-4000-8000-0000000000a1';
    const site = { workspaceId: foundingWorkspaceId, connectionId: siteId };

    it('lists a Jira site’s objectives with the followed keys Jira could not find', async () => {
      const database = ObjectiveRecordsDatabase.required(store);
      await database.addJiraSite({ id: siteId });
      await database.writer.replace({
        ...site,
        records: InMemoryObjectiveRecords.empty(),
        truncated: false,
        droppedKeys: ['DL-99'],
        syncedAt: fixedNow,
      });

      expect(
        await database.reader.recordsFor({ workspaceId: foundingWorkspaceId }),
      ).toEqual([
        expect.objectContaining({
          connectionId: siteId,
          provider: 'jira',
          accountLogin: 'Ada Example',
          site: 'acme.atlassian.net',
          droppedKeys: ['DL-99'],
        }),
      ]);
    });

    it('keeps the dropped keys through a failed read and replaces them with the next good one', async () => {
      const database = ObjectiveRecordsDatabase.required(store);
      await database.addJiraSite({ id: siteId });
      const read = async () =>
        (
          await database.reader.recordsFor({ workspaceId: foundingWorkspaceId })
        )[0];
      await database.writer.replace({
        ...site,
        records: InMemoryObjectiveRecords.empty(),
        truncated: false,
        droppedKeys: ['DL-99'],
        syncedAt: fixedNow,
      });

      await database.writer.recordFailure({
        ...site,
        error: 'Jira answered 503. Dash tries again at the next sync.',
        attemptedAt: new Date(fixedNow.getTime() + 1000),
      });
      expect(await read()).toMatchObject({
        droppedKeys: ['DL-99'],
        lastError: 'Jira answered 503. Dash tries again at the next sync.',
      });

      await database.writer.replace({
        ...site,
        records: InMemoryObjectiveRecords.empty(),
        truncated: false,
        droppedKeys: [],
        syncedAt: new Date(fixedNow.getTime() + 2000),
      });
      expect(await read()).toMatchObject({ droppedKeys: [], lastError: null });
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleObjectiveRecordReader Jira site connections',
  () => {
    const adasId = '10000000-0000-4000-8000-0000000000a1';
    const secondId = '10000000-0000-4000-8000-0000000000a2';

    it('finds every connection on a site in the workspace, whatever the letter case', async () => {
      const database = ObjectiveRecordsDatabase.required(store);
      await database.addJiraSite({ id: adasId });
      await database.addJiraSite({ id: secondId, email: 'ada@second.example' });
      const onSite = async (props: { site: string; workspaceId: string }) =>
        (
          await database.reader.syncTargets({
            providers: ['jira'],
            limit: 10,
            ...props,
          })
        )
          .map(({ connectionId }) => connectionId)
          .toSorted();
      const site = 'ACME.atlassian.net';

      expect(await onSite({ site, workspaceId: foundingWorkspaceId })).toEqual([
        adasId,
        secondId,
      ]);
      expect(await onSite({ site, workspaceId: otherWorkspaceId })).toEqual([]);
      expect(
        await onSite({
          site: 'other.atlassian.net',
          workspaceId: foundingWorkspaceId,
        }),
      ).toEqual([]);
    });
  },
);
