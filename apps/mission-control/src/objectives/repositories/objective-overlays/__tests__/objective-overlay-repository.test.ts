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

import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import { ObjectiveRecordsDatabase } from '#src/objectives/__tests__/support/objective-records-database.ts';
import {
  adaId,
  graceId,
  otherWorkspaceId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import {
  objectiveOverlayOrphanTable,
  objectiveOverlayTable,
} from '#src/objectives/repositories/objective-overlays/objective-overlays-table.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');
const betaId = '10000000-0000-4000-8000-0000000000b7';
const byAda = { workspaceId: foundingWorkspaceId, userId: adaId };
let store: ObjectiveRecordsDatabase | undefined;

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await ObjectiveRecordsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_objective_overlay_repository',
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
  'DrizzleObjectiveOverlayRepository',
  () => {
    it('changes only the fields given and clears a field set to null', async () => {
      const overlays = ObjectiveRecordsDatabase.required(store).overlays;

      await overlays.save({
        ...byAda,
        id: 'PVT_docs',
        changes: { parked: true, priority: 'P2', manualProgress: 30 },
      });
      const saved = await overlays.save({
        ...byAda,
        id: 'PVT_docs',
        changes: { priority: null, dueDate: '2027-02-01' },
      });

      expect(saved).toEqual({
        id: 'PVT_docs',
        parked: true,
        manualProgress: 30,
        priority: null,
        dueDate: '2027-02-01',
      });
    });

    it('gives two members one overlay and records who edited it last', async () => {
      const database = ObjectiveRecordsDatabase.required(store);

      await database.overlays.save({
        ...byAda,
        id: 'PVT_docs',
        changes: { parked: true },
      });
      await database.overlays.save({
        ...byAda,
        userId: graceId,
        id: 'PVT_docs',
        changes: { priority: 'P1' },
      });

      expect([
        ...(
          await database.overlays.listFor({ workspaceId: foundingWorkspaceId })
        ).values(),
      ]).toEqual([expect.objectContaining({ parked: true, priority: 'P1' })]);
      expect(
        await database.database.system
          .select({ updatedBy: objectiveOverlayTable.updatedBy })
          .from(objectiveOverlayTable),
      ).toEqual([{ updatedBy: graceId }]);
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleObjectiveOverlayRepository workspaces',
  () => {
    it('keeps the same node separate in two workspaces', async () => {
      const database = ObjectiveRecordsDatabase.required(store);
      await database.addGracesConnection({
        id: betaId,
        workspaceId: otherWorkspaceId,
      });

      await database.overlays.save({
        ...byAda,
        id: 'PVT_docs',
        changes: { priority: 'P1' },
      });
      await database.overlays.save({
        workspaceId: otherWorkspaceId,
        userId: graceId,
        id: 'PVT_docs',
        changes: { priority: 'P3' },
      });

      expect(
        (
          await database.overlays.listFor({ workspaceId: foundingWorkspaceId })
        ).get('PVT_docs')?.priority,
      ).toBe('P1');
      expect(
        (
          await database.overlays.listFor({ workspaceId: otherWorkspaceId })
        ).get('PVT_docs')?.priority,
      ).toBe('P3');
    });

    it('keeps the overlay and its orphan, edited by nobody, when its last editor is deleted', async () => {
      const database = ObjectiveRecordsDatabase.required(store);
      await database.overlays.save({
        ...byAda,
        userId: graceId,
        id: 'PVT_gone',
        changes: { parked: true },
      });
      await database.orphans.recordMissingNodes();

      await database.database.system
        .delete(userTable)
        .where(eq(userTable.id, graceId));

      expect(
        await database.database.system
          .select({ updatedBy: objectiveOverlayTable.updatedBy })
          .from(objectiveOverlayTable),
      ).toEqual([{ updatedBy: null }]);
      expect(
        await database.database.system
          .select({ updatedBy: objectiveOverlayOrphanTable.updatedBy })
          .from(objectiveOverlayOrphanTable),
      ).toEqual([{ updatedBy: null }]);
    });
  },
);
