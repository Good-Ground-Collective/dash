import { objectiveDependencyTable } from '#src/objectives/repositories/objective-dependencies/objective-dependencies-table.ts';
import {
  objectiveOverlayOrphanTable,
  objectiveOverlayTable,
} from '#src/objectives/repositories/objective-overlays/objective-overlays-table.ts';
import {
  objectiveActivityTable,
  objectiveDetailTable,
  objectiveEpicTable,
  objectiveInitiativeTable,
  objectivePlacementTable,
  objectiveSyncTable,
  objectiveTicketTable,
} from '#src/objectives/repositories/objective-records/objective-records-table.ts';
import type { RequestScopedFixture } from '#src/workspaces/__tests__/support/request-scoped/request-scoped-fixture.ts';

const at = new Date('2026-11-26T12:00:00Z');

class TrackedRow {
  static under(connectionId: string) {
    return {
      connectionId,
      nodeId: 'N1',
      title: 'Seeded',
      url: 'https://github.com/acme/app/issues/1',
      state: 'open',
      statusName: 'Open',
      stage: 'todo',
      lastActivityAt: at,
      syncedAt: at,
    } as const;
  }
}

/** The overlays of the objectives module and the rows its tracker reads store. */
export const objectiveFixtures = {
  objective_overlay: {
    ownedBy: 'workspace',
    seed: (executor, rows) =>
      executor
        .insert(objectiveOverlayTable)
        .values({ workspaceId: rows.workspace, nodeId: 'N1' }),
  },
  objective_overlay_orphan: {
    ownedBy: 'workspace',
    seed: (executor, rows) =>
      executor
        .insert(objectiveOverlayOrphanTable)
        .values({ workspaceId: rows.workspace, nodeId: 'N1' }),
  },
  objective_sync: {
    ownedBy: 'connection',
    seed: (executor, rows) =>
      executor
        .insert(objectiveSyncTable)
        .values({ connectionId: rows.connection, lastAttemptedAt: at }),
  },
  objective_initiative: {
    ownedBy: 'connection',
    seed: (executor, rows) =>
      executor
        .insert(objectiveInitiativeTable)
        .values(TrackedRow.under(rows.connection)),
  },
  objective_epic: {
    ownedBy: 'connection',
    seed: (executor, rows) =>
      executor
        .insert(objectiveEpicTable)
        .values(TrackedRow.under(rows.connection)),
  },
  objective_ticket: {
    ownedBy: 'connection',
    seed: (executor, rows) =>
      executor.insert(objectiveTicketTable).values({
        ...TrackedRow.under(rows.connection),
        epicNodeId: 'E1',
        position: 0,
      }),
  },
  objective_placement: {
    ownedBy: 'connection',
    seed: (executor, rows) =>
      executor.insert(objectivePlacementTable).values({
        connectionId: rows.connection,
        initiativeNodeId: 'I1',
        epicNodeId: 'E1',
        syncedAt: at,
      }),
  },
  objective_ticket_dependency: {
    ownedBy: 'connection',
    seed: (executor, rows) =>
      executor.insert(objectiveDependencyTable).values({
        connectionId: rows.connection,
        ticketNodeId: 'T1',
        blockedByNodeId: 'T2',
        syncedAt: at,
      }),
  },
  objective_activity: {
    ownedBy: 'connection',
    seed: (executor, rows) =>
      executor.insert(objectiveActivityTable).values({
        connectionId: rows.connection,
        ticketNodeId: 'T1',
        kind: 'commented',
        occurredAt: at,
        url: 'https://github.com/acme/app/issues/1',
        syncedAt: at,
      }),
  },
  objective_detail: {
    ownedBy: 'connection',
    seed: (executor, rows) =>
      executor.insert(objectiveDetailTable).values({
        connectionId: rows.connection,
        nodeId: 'N1',
        level: 'epic',
        syncedAt: at,
      }),
  },
} satisfies Record<string, RequestScopedFixture>;
