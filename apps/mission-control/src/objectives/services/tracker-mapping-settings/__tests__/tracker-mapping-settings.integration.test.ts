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

import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';
import { ObjectiveRecordsDatabase } from '#src/objectives/__tests__/support/objective-records-database.ts';
import {
  fixedNow,
  ObjectivesFixtures,
  ownedId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { objectiveTicketTable } from '#src/objectives/repositories/objective-records/objective-records-table.ts';
import { DrizzleTrackerMappedRowRepository } from '#src/objectives/repositories/tracker-mapped-rows/tracker-mapped-row-repository.ts';
import { DrizzleTrackerMappingChangeRepository } from '#src/objectives/repositories/tracker-mapping-changes/tracker-mapping-change-repository.ts';
import { DrizzleTrackerMappingRepository } from '#src/objectives/repositories/tracker-mappings/tracker-mapping-repository.ts';
import { LiveFieldMappingChangeAnnouncer } from '#src/objectives/services/field-mapping-change-announcer/field-mapping-change-announcer.ts';
import { TrackedMappingApplier } from '#src/objectives/services/tracker-mapping-applier/mapping-applier.ts';
import { TrackedTrackerMappingSettings } from '#src/objectives/services/tracker-mapping-settings/tracker-mapping-settings.ts';
import { TrackerRecords } from '#src/objectives/services/tracker-records/tracker-records.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');

let store: ObjectiveRecordsDatabase;
let mappingId: string;

class Stored {
  static mappings() {
    const { database } = ObjectiveRecordsDatabase.required(store);
    return new DrizzleTrackerMappingRepository({ database });
  }

  static settings() {
    const { database } = ObjectiveRecordsDatabase.required(store);
    const mappings = Stored.mappings();
    const rows = new DrizzleTrackerMappedRowRepository();
    return new TrackedTrackerMappingSettings({
      mappings,
      rows,
      changes: new DrizzleTrackerMappingChangeRepository({ database }),
      applier: new TrackedMappingApplier({ mappings, rows }),
      announcer: new LiveFieldMappingChangeAnnouncer({
        liveEvents: new InProcessLiveEvents(),
      }),
    });
  }

  /** One labelled ticket of acme, read with the Severity value High. */
  static async read(): Promise<void> {
    const records = TrackerRecords.from({
      ...ObjectivesFixtures.snapshot(),
      epics: [
        ObjectivesFixtures.epic({
          externalId: 'E1',
          initiativeIds: ['PVT_launch'],
        }),
      ],
      tickets: [
        ObjectivesFixtures.ticket({
          externalId: 'T1',
          epicId: 'E1',
          position: 0,
          scopeKey: 'github:acme',
          labels: ['status:wip'],
          priorityRaw: 'High',
          priorityFieldId: 'Severity',
          url: 'https://github.com/acme/app/issues/1',
        }),
      ],
    });
    await ObjectiveRecordsDatabase.required(store).writer.replace({
      workspaceId: foundingWorkspaceId,
      connectionId: ownedId,
      records,
      truncated: false,
      droppedKeys: [],
      syncedAt: fixedNow,
    });
  }

  static async ticket() {
    const { database } = ObjectiveRecordsDatabase.required(store);
    const [ticket] = await database.system
      .select({
        stage: objectiveTicketTable.stage,
        priority: objectiveTicketTable.priority,
      })
      .from(objectiveTicketTable)
      .where(eq(objectiveTicketTable.connectionId, ownedId));
    return ticket;
  }
}

beforeAll(async () => {
  if (databaseUrl === null) {
    return;
  }
  store = await ObjectiveRecordsDatabase.open({
    serverUrl: databaseUrl,
    name: 'dash_test_mapping_settings',
  });
});

beforeEach(async () => {
  if (databaseUrl === null) {
    return;
  }
  await store.reset();
  await Stored.read();
  const mapping = await Stored.mappings().findOrCreate({
    workspaceId: foundingWorkspaceId,
    provider: 'github',
    scopeKey: 'github:acme',
  });
  mappingId = mapping.id;
});

afterAll(async () => {
  await store?.close();
});

describe.skipIf(databaseUrl === null)('a change over Postgres', () => {
  const target = () => ({ workspaceId: foundingWorkspaceId, mappingId });

  it('restages the stored ticket with a row’s new values', async () => {
    await Stored.settings().setStage({
      ...target(),
      stage: 'review',
      source: 'label',
      values: ['status:wip'],
    });

    expect(await Stored.ticket()).toMatchObject({ stage: 'review' });
  });

  it('keeps a row’s values when the new source’s value is placed elsewhere', async () => {
    const settings = Stored.settings();
    const row = { ...target(), source: 'project_status' } as const;
    await settings.setStage({ ...row, stage: 'done', values: ['Shipped'] });
    await settings.setStage({
      ...target(),
      stage: 'doing',
      source: 'label',
      values: ['status:wip'],
    });

    await expect(
      settings.setStage({ ...row, stage: 'doing', values: ['Shipped'] }),
    ).rejects.toMatchObject({ code: 'VALUE_ALREADY_MAPPED' });

    expect(
      await Stored.mappings().stageValues({
        workspaceId: foundingWorkspaceId,
        mappingId,
      }),
    ).toContainEqual({
      stage: 'doing',
      source: 'label',
      values: ['status:wip'],
    });
  });

  it('gives the stored ticket the priority of the row its value is placed in', async () => {
    const settings = Stored.settings();
    await settings.setPriorityField({
      ...target(),
      field: { id: 'Severity', name: 'Severity' },
    });

    await settings.setPriority({
      ...target(),
      priority: 'P3',
      values: ['High'],
    });

    expect(await Stored.ticket()).toMatchObject({ priority: 'P3' });
  });
});
