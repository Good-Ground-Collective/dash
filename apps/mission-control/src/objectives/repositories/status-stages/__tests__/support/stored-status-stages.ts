import { ObjectiveRecordsDatabase } from '#src/objectives/__tests__/support/objective-records-database.ts';
import {
  fixedNow,
  ObjectivesFixtures,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import type { ObjectiveRecords } from '#src/objectives/contracts/objective-records.ts';
import {
  objectiveEpicTable,
  objectiveTicketTable,
} from '#src/objectives/repositories/objective-records/objective-records-table.ts';
import type { ObjectiveRestage } from '#src/objectives/repositories/objective-records/objective-record-writer.ts';
import { DrizzleStatusStageRepository } from '#src/objectives/repositories/status-stages/status-stage-repository.ts';
import { TrackedStatusStageOverrides } from '#src/objectives/services/status-stage-overrides/status-stage-overrides.ts';
import { TrackerRecords } from '#src/objectives/services/tracker-records/tracker-records.ts';

export const refinement = {
  statusName: 'Ready for Refinement',
  stage: 'todo',
} as const;

/** A migrated test database with Ada, Grace and Ada’s acme connection, for the status stage repository. */
export class StoredStatusStages {
  private store: ObjectiveRecordsDatabase | undefined;

  get database(): ObjectiveRecordsDatabase {
    return ObjectiveRecordsDatabase.required(this.store);
  }

  async open(props: { serverUrl: string | null; name: string }): Promise<void> {
    if (props.serverUrl !== null) {
      this.store = await ObjectiveRecordsDatabase.open({
        serverUrl: props.serverUrl,
        name: props.name,
      });
    }
  }

  async reset(): Promise<void> {
    await this.store?.reset();
  }

  async close(): Promise<void> {
    await this.store?.close();
  }

  repository(): DrizzleStatusStageRepository {
    return new DrizzleStatusStageRepository({
      database: this.database.database,
    });
  }

  /** What a reconcile of the connection does: stores the read, with the owner’s choices applied inside the store. */
  async read(props: {
    connectionId: string;
    provider: string;
    records: ObjectiveRecords;
    restage?: ObjectiveRestage;
  }): Promise<void> {
    await this.database.writer.replace({
      connectionId: props.connectionId,
      records: props.records,
      restage: props.restage ?? this.restaging(props),
      truncated: false,
      droppedKeys: [],
      syncedAt: fixedNow,
    });
  }

  /** The restage a reconcile passes the writer. */
  restaging(props: {
    connectionId: string;
    provider: string;
  }): ObjectiveRestage {
    const overrides = new TrackedStatusStageOverrides({
      statusStages: this.repository(),
    });
    return ({ records, transaction }) =>
      overrides.apply({ ...props, records, transaction });
  }

  /** The stage of every stored epic and ticket, by node id. */
  async stages(): Promise<[string, string][]> {
    const orm = this.database.database.orm;
    const epics = await orm.select().from(objectiveEpicTable);
    const tickets = await orm.select().from(objectiveTicketTable);
    return [...epics, ...tickets]
      .map(({ nodeId, stage }): [string, string] => [nodeId, stage])
      .toSorted(([left], [right]) => left.localeCompare(right));
  }

  /** Two Projects, each with an open epic and ticket in “Ready for Refinement” and a closed ticket in the same status, read as GitHub’s tracker reports them. */
  static twoProjects(): ObjectiveRecords {
    const { initiative, epic, ticket } = ObjectivesFixtures;
    return TrackerRecords.from({
      initiatives: [
        initiative({ externalId: 'PVT_north', title: 'North' }),
        initiative({ externalId: 'PVT_south', title: 'South' }),
      ],
      epics: ['north', 'south'].map((name) =>
        epic({
          externalId: `E_${name}`,
          initiativeIds: [`PVT_${name}`],
          ...refinement,
        }),
      ),
      tickets: ['north', 'south'].flatMap((name) => [
        ticket({
          externalId: `T_${name}`,
          epicId: `E_${name}`,
          position: 0,
          ...refinement,
        }),
        ticket({
          externalId: `T_${name}_closed`,
          epicId: `E_${name}`,
          position: 1,
          state: 'closed',
          ...refinement,
        }),
      ]),
      activity: [],
      truncated: false,
    });
  }

  /** One epic in both Projects, north first, with an open ticket, each in “Ready for Refinement”. */
  static sharedEpic(): ObjectiveRecords {
    const { initiative, epic, ticket } = ObjectivesFixtures;
    return TrackerRecords.from({
      initiatives: [
        initiative({ externalId: 'PVT_north', title: 'North' }),
        initiative({ externalId: 'PVT_south', title: 'South' }),
      ],
      epics: [
        epic({
          externalId: 'E_shared',
          initiativeIds: ['PVT_north', 'PVT_south'],
          ...refinement,
        }),
      ],
      tickets: [
        ticket({
          externalId: 'T_shared',
          epicId: 'E_shared',
          position: 0,
          ...refinement,
        }),
      ],
      activity: [],
      truncated: false,
    });
  }
}
