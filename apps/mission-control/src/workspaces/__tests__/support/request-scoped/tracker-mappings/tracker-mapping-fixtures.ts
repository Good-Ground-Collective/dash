import {
  trackerMappingPriorityValueTable,
  trackerMappingSeenValueTable,
  trackerMappingStageValueTable,
  trackerMappingTable,
} from '#src/objectives/repositories/tracker-mappings/tracker-mappings-table.ts';
import type { RequestScopedFixture } from '#src/workspaces/__tests__/support/request-scoped/request-scoped-fixture.ts';

/** The tracker mappings and their values. Each workspace's own mapping is in its seeded rows. */
export const trackerMappingFixtures = {
  tracker_mapping: {
    ownedBy: 'workspace',
    seed: (executor, rows) =>
      executor.insert(trackerMappingTable).values({
        workspaceId: rows.workspace,
        provider: 'github',
        scopeKey: 'github:planted',
      }),
  },
  tracker_mapping_stage_value: {
    ownedBy: 'mapping',
    seed: (executor, rows) =>
      executor.insert(trackerMappingStageValueTable).values({
        mappingId: rows.mapping,
        stage: 'doing',
        source: 'label',
        value: 'wip',
      }),
  },
  tracker_mapping_priority_value: {
    ownedBy: 'mapping',
    seed: (executor, rows) =>
      executor
        .insert(trackerMappingPriorityValueTable)
        .values({ mappingId: rows.mapping, priority: 'P1', value: 'High' }),
  },
  tracker_mapping_seen_value: {
    ownedBy: 'mapping',
    seed: (executor, rows) =>
      executor.insert(trackerMappingSeenValueTable).values({
        mappingId: rows.mapping,
        kind: 'label',
        value: 'wip',
        ticketCount: 1,
      }),
  },
} satisfies Record<string, RequestScopedFixture>;
