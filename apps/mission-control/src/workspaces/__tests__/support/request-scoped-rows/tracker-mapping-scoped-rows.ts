import {
  trackerMappingPriorityValueTable,
  trackerMappingSeenValueTable,
  trackerMappingStageValueTable,
  trackerMappingTable,
} from '#src/objectives/repositories/tracker-mappings/tracker-mappings-table.ts';
import { ScopedOwners } from '#src/workspaces/__tests__/support/request-scoped-rows/scoped-owners.ts';
import type { ScopedTableRows } from '#src/workspaces/__tests__/support/request-scoped-rows/scoped-table-rows.ts';
import type { RequestScopedTable } from '#src/workspaces/definitions/table-scopes/request-scoped-tables.ts';

/**
 * The rows of the tracker mappings and their values. The mappings themselves are seeded
 * parents.
 */
export const trackerMappingScopedRows = {
  tracker_mapping: {
    table: trackerMappingTable,
    owner: trackerMappingTable.workspaceId,
    ownerOf: ScopedOwners.workspace,
    row: ({ workspaceId }) => ({
      workspaceId,
      provider: 'github',
      scopeKey: 'github:planted',
    }),
    change: { scopeName: 'rewritten' },
  },
  tracker_mapping_stage_value: {
    table: trackerMappingStageValueTable,
    owner: trackerMappingStageValueTable.mappingId,
    ownerOf: ScopedOwners.mapping,
    row: ({ mappingId }) => ({
      mappingId,
      stage: 'doing',
      source: 'label',
      value: 'wip',
    }),
    change: { value: 'rewritten' },
  },
  tracker_mapping_priority_value: {
    table: trackerMappingPriorityValueTable,
    owner: trackerMappingPriorityValueTable.mappingId,
    ownerOf: ScopedOwners.mapping,
    row: ({ mappingId }) => ({ mappingId, priority: 'P1', value: 'High' }),
    change: { value: 'rewritten' },
  },
  tracker_mapping_seen_value: {
    table: trackerMappingSeenValueTable,
    owner: trackerMappingSeenValueTable.mappingId,
    ownerOf: ScopedOwners.mapping,
    row: ({ mappingId }) => ({
      mappingId,
      kind: 'label',
      value: 'wip',
      ticketCount: 1,
    }),
    change: { ticketCount: 7 },
  },
} satisfies Partial<Record<RequestScopedTable, ScopedTableRows>>;
