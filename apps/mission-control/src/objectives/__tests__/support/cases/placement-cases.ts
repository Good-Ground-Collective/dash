import { expect, it } from 'vitest';

import {
  fixedNow,
  ObjectivesFixtures,
  otherWorkspaceId,
  ownedId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import type { ObjectiveRecordReader } from '#src/objectives/repositories/objective-records/objective-record-reader.ts';
import type { ObjectiveRecordWriter } from '#src/objectives/repositories/objective-records/objective-record-writer.ts';
import { TrackerRecords } from '#src/objectives/services/tracker-records/tracker-records.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

/** One objective store under test, and how to start each test from an empty one holding the owned connection. */
export interface PlacementSubject {
  label: string;
  skip: boolean;
  reset(): Promise<void>;
  reader(): Pick<ObjectiveRecordReader, 'placementsFor'>;
  writer(): Pick<ObjectiveRecordWriter, 'replace'>;
}

/** The behaviour every store of epics, initiatives and placements shares. */
export class PlacementCases {
  static register(subject: PlacementSubject): void {
    it.skipIf(subject.skip)(
      `${subject.label}: lists the stored epics, initiatives and placements under the connection that holds them, with no tickets or activity`,
      async () => {
        await subject.reset();
        const read = TrackerRecords.from(ObjectivesFixtures.snapshot());
        await subject.writer().replace({
          workspaceId: foundingWorkspaceId,
          connectionId: ownedId,
          records: read,
          truncated: false,
          droppedKeys: [],
          syncedAt: fixedNow,
        });

        const [placements] = await subject
          .reader()
          .placementsFor({ workspaceId: foundingWorkspaceId });

        expect(read.initiatives).not.toEqual([]);
        expect(read.epics).not.toEqual([]);
        expect(read.placements).not.toEqual([]);
        expect(placements?.connectionId).toBe(ownedId);
        expect(placements?.records).toEqual({
          initiatives: expect.arrayContaining(read.initiatives),
          epics: expect.arrayContaining(read.epics),
          placements: expect.arrayContaining(read.placements),
        });
        expect(placements?.records.initiatives).toHaveLength(
          read.initiatives.length,
        );
        expect(placements?.records.epics).toHaveLength(read.epics.length);
        expect(placements?.records.placements).toHaveLength(
          read.placements.length,
        );
        expect(Object.keys(placements?.records ?? {}).toSorted()).toEqual([
          'epics',
          'initiatives',
          'placements',
        ]);
      },
    );

    it.skipIf(subject.skip)(
      `${subject.label}: lists nothing for a workspace with no connection`,
      async () => {
        await subject.reset();
        await subject.writer().replace({
          workspaceId: foundingWorkspaceId,
          connectionId: ownedId,
          records: TrackerRecords.from(ObjectivesFixtures.snapshot()),
          truncated: false,
          droppedKeys: [],
          syncedAt: fixedNow,
        });

        expect(
          await subject
            .reader()
            .placementsFor({ workspaceId: otherWorkspaceId }),
        ).toEqual([]);
      },
    );
  }
}
