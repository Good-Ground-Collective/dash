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
import { ScopedOwners } from '#src/workspaces/__tests__/support/request-scoped-rows/scoped-owners.ts';
import type { ScopedTableRows } from '#src/workspaces/__tests__/support/request-scoped-rows/scoped-table-rows.ts';
import type { RequestScopedTable } from '#src/workspaces/definitions/table-scopes/request-scoped-tables.ts';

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
    };
  }
}

/** The rows of the objectives module's overlays and of what its reads store. */
export const objectiveScopedRows = {
  objective_overlay: {
    table: objectiveOverlayTable,
    owner: objectiveOverlayTable.workspaceId,
    ownerOf: ScopedOwners.workspace,
    row: ({ workspaceId }) => ({ workspaceId, nodeId: 'N1' }),
    change: { parked: true },
  },
  objective_overlay_orphan: {
    table: objectiveOverlayOrphanTable,
    owner: objectiveOverlayOrphanTable.workspaceId,
    ownerOf: ScopedOwners.workspace,
    row: ({ workspaceId }) => ({ workspaceId, nodeId: 'N1' }),
    change: { keptAt: at },
  },
  objective_sync: {
    table: objectiveSyncTable,
    owner: objectiveSyncTable.connectionId,
    ownerOf: ScopedOwners.connection,
    row: ({ connectionId }) => ({ connectionId, lastAttemptedAt: at }),
    change: { lastError: 'rewritten' },
  },
  objective_initiative: {
    table: objectiveInitiativeTable,
    owner: objectiveInitiativeTable.connectionId,
    ownerOf: ScopedOwners.connection,
    row: ({ connectionId }) => TrackedRow.under(connectionId),
    change: { title: 'rewritten' },
  },
  objective_epic: {
    table: objectiveEpicTable,
    owner: objectiveEpicTable.connectionId,
    ownerOf: ScopedOwners.connection,
    row: ({ connectionId }) => TrackedRow.under(connectionId),
    change: { title: 'rewritten' },
  },
  objective_ticket: {
    table: objectiveTicketTable,
    owner: objectiveTicketTable.connectionId,
    ownerOf: ScopedOwners.connection,
    row: ({ connectionId }) => ({
      ...TrackedRow.under(connectionId),
      epicNodeId: 'E1',
      position: 0,
    }),
    change: { title: 'rewritten' },
  },
  objective_placement: {
    table: objectivePlacementTable,
    owner: objectivePlacementTable.connectionId,
    ownerOf: ScopedOwners.connection,
    row: ({ connectionId }) => ({
      connectionId,
      initiativeNodeId: 'I1',
      epicNodeId: 'E1',
      syncedAt: at,
    }),
    change: { position: 7 },
  },
  objective_ticket_dependency: {
    table: objectiveDependencyTable,
    owner: objectiveDependencyTable.connectionId,
    ownerOf: ScopedOwners.connection,
    row: ({ connectionId }) => ({
      connectionId,
      ticketNodeId: 'T1',
      blockedByNodeId: 'T2',
      syncedAt: at,
    }),
    change: { blockedByNodeId: 'T3' },
  },
  objective_activity: {
    table: objectiveActivityTable,
    owner: objectiveActivityTable.connectionId,
    ownerOf: ScopedOwners.connection,
    row: ({ connectionId }) => ({
      connectionId,
      ticketNodeId: 'T1',
      kind: 'commented',
      occurredAt: at,
      url: 'https://github.com/acme/app/issues/1',
      syncedAt: at,
    }),
    change: { actor: 'rewritten' },
  },
  objective_detail: {
    table: objectiveDetailTable,
    owner: objectiveDetailTable.connectionId,
    ownerOf: ScopedOwners.connection,
    row: ({ connectionId }) => ({
      connectionId,
      nodeId: 'N1',
      level: 'epic',
      syncedAt: at,
    }),
    change: { description: 'rewritten' },
  },
} satisfies Partial<Record<RequestScopedTable, ScopedTableRows>>;
