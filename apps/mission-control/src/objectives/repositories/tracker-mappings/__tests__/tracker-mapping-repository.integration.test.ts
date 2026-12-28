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

import { otherWorkspaceId } from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { TrackerValueAlreadyMappedError } from '#src/objectives/definitions/tracker-mappings/tracker-mapping-errors.ts';
import { TrackerFieldCases } from '#src/objectives/repositories/tracker-mappings/__tests__/support/tracker-field-cases.ts';
import { TrackerMappingCases } from '#src/objectives/repositories/tracker-mappings/__tests__/support/tracker-mapping-cases.ts';
import { DrizzleTrackerMappingRepository } from '#src/objectives/repositories/tracker-mappings/tracker-mapping-repository.ts';
import {
  trackerMappingSeenValueTable,
  trackerMappingStageValueTable,
  trackerMappingTable,
} from '#src/objectives/repositories/tracker-mappings/tracker-mappings-table.ts';
import { MigratedTestDatabase } from '#src/platform/__tests__/support/migrated-test-database.ts';
import type { PostgresDatabase } from '#src/platform/services/database/database.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { workspaceTable } from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

const databaseUrl = inject('databaseUrl');
const acme = {
  workspaceId: foundingWorkspaceId,
  provider: 'github',
  scopeKey: 'github:acme',
} as const;

let database: PostgresDatabase;

class StoredMappings {
  static repository(): DrizzleTrackerMappingRepository {
    return new DrizzleTrackerMappingRepository({ database });
  }
}

beforeAll(async () => {
  if (databaseUrl === null) {
    return;
  }
  database = await MigratedTestDatabase.open({
    serverUrl: databaseUrl,
    name: 'dash_test_tracker_mappings',
  });
});

beforeEach(async () => {
  if (databaseUrl === null) {
    return;
  }
  await database.system.delete(trackerMappingTable);
  await database.system
    .insert(workspaceTable)
    .values([
      { id: foundingWorkspaceId, name: 'Founding' },
      { id: otherWorkspaceId, name: 'Other' },
    ])
    .onConflictDoNothing();
});

afterAll(async () => {
  await database?.close();
});

describe.skipIf(databaseUrl === null)('the stored tracker mappings', () => {
  TrackerMappingCases.define(() => StoredMappings.repository());
  TrackerFieldCases.define(() => StoredMappings.repository());
});

describe.skipIf(databaseUrl === null)('writing inside a transaction', () => {
  it('leaves the caller’s transaction usable after a refused value', async () => {
    const mappings = StoredMappings.repository();
    const { id: mappingId } = await mappings.findOrCreate(acme);
    const row = { mappingId, source: 'label', values: ['wip'] } as const;

    await database.system.transaction(async (transaction) => {
      await mappings.setStage({
        workspaceId: foundingWorkspaceId,
        ...row,
        stage: 'doing',
        transaction,
      });
      await expect(
        mappings.setStage({
          workspaceId: foundingWorkspaceId,
          ...row,
          stage: 'review',
          transaction,
        }),
      ).rejects.toThrow(TrackerValueAlreadyMappedError);
      await mappings.recordSeen({
        workspaceId: foundingWorkspaceId,
        mappingId,
        values: [{ kind: 'label', value: 'bug', ticketCount: 1 }],
        transaction,
      });
    });

    expect(
      await mappings.stageValues({
        workspaceId: foundingWorkspaceId,
        mappingId,
      }),
    ).toEqual([{ stage: 'doing', source: 'label', values: ['wip'] }]);
    const [listed] = await mappings.list({ workspaceId: foundingWorkspaceId });
    expect(listed?.unmappedCount).toBe(1);
  });
});

describe.skipIf(databaseUrl === null)('seeing a value again', () => {
  it('refreshes its ticket count and last seen time', async () => {
    const mappings = StoredMappings.repository();
    const { id: mappingId } = await mappings.findOrCreate(acme);
    const seen = { kind: 'status', value: 'Blocked' } as const;
    await mappings.recordSeen({
      workspaceId: foundingWorkspaceId,
      mappingId,
      values: [{ ...seen, ticketCount: 2 }],
    });
    await database.system
      .update(trackerMappingSeenValueTable)
      .set({ lastSeenAt: new Date(0) });

    await mappings.recordSeen({
      workspaceId: foundingWorkspaceId,
      mappingId,
      values: [{ ...seen, ticketCount: 7 }],
    });

    const [stored] = await database.system
      .select()
      .from(trackerMappingSeenValueTable)
      .where(eq(trackerMappingSeenValueTable.mappingId, mappingId));
    expect(stored?.ticketCount).toBe(7);
    expect(stored?.lastSeenAt.getTime()).toBeGreaterThan(0);
  });
});

describe.skipIf(databaseUrl === null)('deleting a mapping’s workspace', () => {
  it('deletes its mapping, rows and seen values', async () => {
    const mappings = StoredMappings.repository();
    const { id: mappingId } = await mappings.findOrCreate({
      ...acme,
      workspaceId: otherWorkspaceId,
    });
    await mappings.setStage({
      workspaceId: otherWorkspaceId,
      mappingId,
      stage: 'doing',
      source: 'label',
      values: ['wip'],
    });
    await mappings.recordSeen({
      workspaceId: otherWorkspaceId,
      mappingId,
      values: [{ kind: 'label', value: 'wip', ticketCount: 1 }],
    });

    await database.system
      .delete(workspaceTable)
      .where(eq(workspaceTable.id, otherWorkspaceId));

    expect(await database.system.select().from(trackerMappingTable)).toEqual(
      [],
    );
    expect(
      await database.system.select().from(trackerMappingStageValueTable),
    ).toEqual([]);
    expect(
      await database.system.select().from(trackerMappingSeenValueTable),
    ).toEqual([]);
  });
});
