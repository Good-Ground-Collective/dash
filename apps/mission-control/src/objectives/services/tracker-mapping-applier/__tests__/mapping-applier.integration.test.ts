import type { Epic, Ticket } from '@dash/integrations-core';
import { eq } from 'drizzle-orm';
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
  fixedNow,
  ObjectivesFixtures,
  otherWorkspaceId,
  ownedId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import {
  objectiveEpicTable,
  objectiveTicketTable,
} from '#src/objectives/repositories/objective-records/objective-records-table.ts';
import { DrizzleTrackerMappedRowRepository } from '#src/objectives/repositories/tracker-mapped-rows/tracker-mapped-row-repository.ts';
import { DrizzleTrackerMappingRepository } from '#src/objectives/repositories/tracker-mappings/tracker-mapping-repository.ts';
import { trackerMappingTable } from '#src/objectives/repositories/tracker-mappings/tracker-mappings-table.ts';
import { TrackedMappingApplier } from '#src/objectives/services/tracker-mapping-applier/mapping-applier.ts';
import { TrackerRecords } from '#src/objectives/services/tracker-records/tracker-records.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');
const secondId = '10000000-0000-4000-8000-0000000000b2';
const strangerId = '10000000-0000-4000-8000-0000000000b3';
const scope = {
  workspaceId: foundingWorkspaceId,
  provider: 'github',
  scopeKey: 'github:acme',
} as const;

let store: ObjectiveRecordsDatabase;

interface ReadProps {
  connectionId: string;
  workspaceId: string;
  syncedAt?: Date;
  afterMapping?: () => Promise<void>;
}

class Stored {
  static mappings() {
    const { database } = ObjectiveRecordsDatabase.required(store);
    return new DrizzleTrackerMappingRepository({ database });
  }

  static applier() {
    return new TrackedMappingApplier({
      mappings: Stored.mappings(),
      rows: new DrizzleTrackerMappedRowRepository(),
    });
  }

  static system() {
    return ObjectiveRecordsDatabase.required(store).database.system;
  }

  /** Stores one labelled epic and ticket on the connection, through the applier. */
  static async read(props: ReadProps): Promise<void> {
    const labelled = { scopeKey: 'github:acme', labels: ['status:wip'] };
    await Stored.store({ ...props, epic: labelled, ticket: labelled });
  }

  /** Stores one epic and ticket on the connection, through the applier. */
  static async store(
    props: ReadProps & { epic: Partial<Epic>; ticket: Partial<Ticket> },
  ): Promise<void> {
    const { connectionId, workspaceId } = props;
    const records = TrackerRecords.from({
      ...ObjectivesFixtures.snapshot(),
      epics: [ObjectivesFixtures.epic({ ...props.epic, externalId: 'E1' })],
      tickets: [
        ObjectivesFixtures.ticket({
          ...props.ticket,
          externalId: 'T1',
          epicId: 'E1',
          position: 0,
        }),
      ],
    });
    await ObjectiveRecordsDatabase.required(store).writer.replace({
      workspaceId,
      connectionId,
      records,
      restage: async (stored) => {
        const mapped = await Stored.applier().apply({ workspaceId, ...stored });
        await props.afterMapping?.();
        return mapped;
      },
      truncated: false,
      droppedKeys: [],
      syncedAt: props.syncedAt ?? fixedNow,
    });
  }

  static async stages(connectionId: string): Promise<string[]> {
    const rows = [];
    for (const table of [objectiveEpicTable, objectiveTicketTable]) {
      rows.push(
        ...(await Stored.system()
          .select({ stage: table.stage })
          .from(table)
          .where(eq(table.connectionId, connectionId))),
      );
    }
    return rows.map(({ stage }) => stage);
  }

  /** Places `status:wip` and restages in one transaction, running `before` it commits. */
  static async place(before: () => Promise<void> = async () => {}) {
    const mappings = Stored.mappings();
    const { id: mappingId } = await mappings.findOrCreate(scope);
    await Stored.system().transaction(async (transaction) => {
      await mappings.setStage({
        workspaceId: foundingWorkspaceId,
        mappingId,
        stage: 'review',
        source: 'label',
        values: ['status:wip'],
        transaction,
      });
      await Stored.applier().restage({ ...scope, transaction });
      await before();
    });
  }
}

beforeAll(async () => {
  if (databaseUrl === null) {
    return;
  }
  store = await ObjectiveRecordsDatabase.open({
    serverUrl: databaseUrl,
    name: 'dash_test_mapping_applier',
  });
});

beforeEach(async () => {
  if (databaseUrl === null) {
    return;
  }
  await store.reset();
  await Stored.system().delete(trackerMappingTable);
  await store.addGracesConnection({
    id: secondId,
    workspaceId: foundingWorkspaceId,
  });
});

afterAll(async () => {
  await store?.close();
});

describe.skipIf(databaseUrl === null)('restaging stored rows', () => {
  it('moves the rows of every connection of the workspace that shares the org', async () => {
    await store.addGracesConnection({
      id: strangerId,
      workspaceId: otherWorkspaceId,
      installationId: '45',
    });
    await Stored.read({ connectionId: ownedId, ...scope });
    await Stored.read({ connectionId: secondId, ...scope });
    await Stored.read({
      connectionId: strangerId,
      workspaceId: otherWorkspaceId,
    });

    await Stored.place();

    expect(await Stored.stages(ownedId)).toEqual(['review', 'review']);
    expect(await Stored.stages(secondId)).toEqual(['review', 'review']);
    expect(await Stored.stages(strangerId)).toEqual(['todo', 'todo']);
  });
});

describe.skipIf(databaseUrl === null)('restaging Jira rows', () => {
  it('gives an unmapped status the stage its stored category gives a read', async () => {
    const jiraId = '10000000-0000-4000-8000-0000000000b4';
    const space = {
      workspaceId: foundingWorkspaceId,
      provider: 'jira',
      scopeKey: 'jira:acme.atlassian.net/DL',
    } as const;
    await store.addJiraSite({ id: jiraId });
    const blocked = {
      scopeKey: space.scopeKey,
      statusName: 'Blocked',
      stage: 'doing',
      statusCategory: 'indeterminate',
    } as const;
    await Stored.store({
      connectionId: jiraId,
      workspaceId: foundingWorkspaceId,
      epic: blocked,
      ticket: { ...blocked, stage: 'todo', statusCategory: 'new' },
    });
    const mappings = Stored.mappings();
    const { id: mappingId } = await mappings.findOrCreate(space);
    const restage = async (values: string[]) =>
      Stored.system().transaction(async (transaction) => {
        const row = { mappingId, stage: 'review', source: 'status' } as const;
        await mappings.setStage({
          workspaceId: foundingWorkspaceId,
          ...row,
          values,
          transaction,
        });
        await Stored.applier().restage({ ...space, transaction });
      });

    await restage(['Blocked']);
    expect(await Stored.stages(jiraId)).toEqual(['review', 'review']);
    await restage([]);
    expect(await Stored.stages(jiraId)).toEqual(['doing', 'todo']);
  });
});

const readers = [
  { read: 'a re-read', connectionId: ownedId },
  { read: 'another connection’s first read', connectionId: secondId },
];

describe.skipIf(databaseUrl === null)('restaging during a read', () => {
  it.each(readers)('waits for $read in flight', async ({ connectionId }) => {
    await Stored.read({ connectionId: ownedId, ...scope });
    const reading = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const inFlight = Stored.read({
      connectionId,
      ...scope,
      syncedAt: new Date(fixedNow.getTime() + 1000),
      afterMapping: async () => {
        reading.resolve();
        await release.promise;
      },
    });
    await reading.promise;

    const change = Stored.place();
    await new Promise((resolve) => setTimeout(resolve, 300));
    release.resolve();
    await Promise.all([inFlight, change]);

    expect(await Stored.stages(ownedId)).toEqual(['review', 'review']);
    expect(await Stored.stages(connectionId)).toEqual(['review', 'review']);
  });

  it.each(readers)(
    'makes $read that arrives meanwhile wait, then apply the new mapping',
    async ({ connectionId }) => {
      await Stored.read({ connectionId: ownedId, ...scope });
      let isStored = false;
      let later: Promise<void> | undefined;

      await Stored.place(async () => {
        later = Stored.read({
          connectionId,
          ...scope,
          syncedAt: new Date(fixedNow.getTime() + 1000),
        }).then(() => {
          isStored = true;
        });
        await new Promise((resolve) => setTimeout(resolve, 300));
        expect(isStored).toBe(false);
      });
      await later;

      expect(await Stored.stages(connectionId)).toEqual(['review', 'review']);
    },
  );

  it('leaves every row as it was when the change is rolled back', async () => {
    await Stored.read({ connectionId: ownedId, ...scope });

    await expect(
      Stored.place(async () => {
        await Promise.reject(new TypeError('rolled back'));
      }),
    ).rejects.toThrow('rolled back');

    expect(await Stored.stages(ownedId)).toEqual(['todo', 'todo']);
  });
});
