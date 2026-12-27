import { beforeEach, describe, expect, it } from 'vitest';

import {
  otherWorkspaceId,
  ownedId,
  personalId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { SeededTrackerMappings } from '#src/objectives/__tests__/support/tracker-mappings/seeded-tracker-mappings.ts';
import { TrackerMappingNotFoundError } from '#src/objectives/definitions/tracker-mappings/tracker-mapping-errors.ts';
import { LiveFieldMappingChangeAnnouncer } from '#src/objectives/services/field-mapping-change-announcer/field-mapping-change-announcer.ts';
import { TrackedMappingApplier } from '#src/objectives/services/tracker-mapping-applier/mapping-applier.ts';
import { TrackedTrackerMappingSettings } from '#src/objectives/services/tracker-mapping-settings/tracker-mapping-settings.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

let seeded: SeededTrackerMappings;
let settings: TrackedTrackerMappingSettings;

beforeEach(async () => {
  seeded = await new SeededTrackerMappings().seed();
  const { harness } = seeded;
  settings = new TrackedTrackerMappingSettings({
    mappings: harness.trackerMappings,
    changes: harness.mappingChanges,
    rows: harness.mappedRows,
    applier: new TrackedMappingApplier({
      mappings: harness.trackerMappings,
      rows: harness.mappedRows,
    }),
    announcer: new LiveFieldMappingChangeAnnouncer({
      liveEvents: harness.liveEvents,
    }),
  });
});

describe('TrackedTrackerMappingSettings', () => {
  it('tells the workspace once for each of two connections sharing an organization', async () => {
    await settings.setStage({
      workspaceId: foundingWorkspaceId,
      mappingId: seeded.acmeId,
      stage: 'done',
      source: 'label',
      values: ['status:wip'],
    });

    expect(seeded.events).toEqual(
      [ownedId, personalId].map((connectionId) => ({
        type: 'objectives.synced',
        audience: { kind: 'workspace', workspaceId: foundingWorkspaceId },
        data: { connectionId },
      })),
    );
  });

  it('holds off the workspace’s reads before writing', async () => {
    await settings.setDueDateField({
      workspaceId: foundingWorkspaceId,
      mappingId: seeded.acmeId,
      field: null,
    });

    expect(seeded.harness.mappedRows.heldWorkspaces[0]).toBe(
      foundingWorkspaceId,
    );
  });

  it('tells a connection whose tickets only a priority restage moved', async () => {
    const elsewhere = '10000000-0000-4000-8000-000000000009';
    seeded.harness.mappingChanges.restagedConnections = [elsewhere];

    await settings.setPriority({
      workspaceId: foundingWorkspaceId,
      mappingId: seeded.spaceId,
      priority: 'P2',
      values: ['Someday'],
    });

    expect(seeded.syncedConnections()).toEqual([{ connectionId: elsewhere }]);
  });

  it('refuses another workspace’s mapping', async () => {
    const change = settings.setPriorityField({
      workspaceId: otherWorkspaceId,
      mappingId: seeded.acmeId,
      field: null,
    });

    await expect(change).rejects.toThrow(TrackerMappingNotFoundError);
  });
});

describe('TrackedTrackerMappingSettings turning due dates off', () => {
  it.each([
    { scope: 'a Jira space', id: () => seeded.spaceId, held: 'none' },
    { scope: 'an organization', id: () => seeded.acmeId, held: undefined },
  ])('holds $held for $scope', async ({ id, held }) => {
    await settings.setDueDateField({
      workspaceId: foundingWorkspaceId,
      mappingId: id(),
      field: null,
    });

    const mappings = await seeded.harness.trackerMappings.fieldMappings({
      workspaceId: foundingWorkspaceId,
    });
    const mapping = mappings.find((candidate) => candidate.id === id());
    expect(mapping?.dueDateField?.id).toBe(held);
  });
});
