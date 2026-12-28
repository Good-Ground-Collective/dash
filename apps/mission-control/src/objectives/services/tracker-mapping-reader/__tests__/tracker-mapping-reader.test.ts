import { describe, expect, it } from 'vitest';

import { SeededTrackerMappings } from '#src/objectives/__tests__/support/tracker-mappings/seeded-tracker-mappings.ts';
import { StoredTrackerMappingReader } from '#src/objectives/services/tracker-mapping-reader/tracker-mapping-reader.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

describe('StoredTrackerMappingReader on a GitHub field named none', () => {
  it('shows it as the chosen due date field', async () => {
    const seeded = await new SeededTrackerMappings().seed();
    const { harness } = seeded;
    await harness.trackerMappings.setDueDateField({
      mappingId: seeded.acmeId,
      field: { id: 'none', name: 'none' },
    });
    const reader = new StoredTrackerMappingReader({
      mappings: harness.trackerMappings,
      catalog: harness.scopeCatalog,
      fieldLister: { of: async () => ({ fields: [], fieldsError: null }) },
    });

    const view = await reader.read({
      workspaceId: foundingWorkspaceId,
      mappingId: seeded.acmeId,
    });

    expect(view.dueDateField).toEqual({ id: 'none', name: 'none' });
  });
});

describe('StoredTrackerMappingReader on a Jira space', () => {
  it.each([
    ['the name a read met', 'Northbound'],
    ['no name before a read meets one', null],
  ])('answers %s', async (_, name) => {
    const seeded = await new SeededTrackerMappings().seed();
    const { harness } = seeded;
    if (name !== null) {
      await harness.trackerMappings.recordScopeName({
        mappingId: seeded.spaceId,
        name,
      });
    }
    const reader = new StoredTrackerMappingReader({
      mappings: harness.trackerMappings,
      catalog: harness.scopeCatalog,
      fieldLister: { of: async () => ({ fields: [], fieldsError: null }) },
    });

    const listed = await reader.list({ workspaceId: foundingWorkspaceId });
    const view = await reader.read({
      workspaceId: foundingWorkspaceId,
      mappingId: seeded.spaceId,
    });

    const space = listed.find(({ id }) => id === seeded.spaceId);
    expect([space?.name, view.name]).toEqual([name, name]);
  });
});
