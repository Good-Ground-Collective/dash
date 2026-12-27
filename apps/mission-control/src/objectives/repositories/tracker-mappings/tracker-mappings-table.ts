import {
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

import {
  trackerMappingProviders,
  type TrackerMappingStage,
  trackerValueKinds,
  trackerValueSources,
} from '#src/objectives/contracts/tracker-mappings/tracker-mappings.ts';
import { workspaceTable } from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

/**
 * How one workspace maps one GitHub organization or Jira space, named by its scope key. The
 * priority and due date fields are null until one is chosen.
 */
export const trackerMappingTable = pgTable(
  'tracker_mapping',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaceTable.id, { onDelete: 'cascade' }),
    provider: text('provider', { enum: trackerMappingProviders }).notNull(),
    scopeKey: text('scope_key').notNull(),
    priorityField: text('priority_field'),
    dueDateField: text('due_date_field'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex('tracker_mapping_workspace_scope_idx').on(
      table.workspaceId,
      table.scopeKey,
    ),
  ],
);

/**
 * A tracker value placed in a stage row. The unique index keeps a value of one source in one row.
 */
export const trackerMappingStageValueTable = pgTable(
  'tracker_mapping_stage_value',
  {
    mappingId: uuid('mapping_id')
      .notNull()
      .references(() => trackerMappingTable.id, { onDelete: 'cascade' }),
    stage: text('stage').$type<TrackerMappingStage>().notNull(),
    source: text('source', { enum: trackerValueSources }).notNull(),
    value: text('value').notNull(),
  },
  (table) => [
    uniqueIndex('tracker_mapping_stage_value_idx').on(
      table.mappingId,
      table.source,
      table.value,
    ),
  ],
);

/** A value reads have met in a mapping's scope, placed or not, so it can be offered for a row. */
export const trackerMappingSeenValueTable = pgTable(
  'tracker_mapping_seen_value',
  {
    mappingId: uuid('mapping_id')
      .notNull()
      .references(() => trackerMappingTable.id, { onDelete: 'cascade' }),
    kind: text('kind', { enum: trackerValueKinds }).notNull(),
    value: text('value').notNull(),
    ticketCount: integer('ticket_count').notNull(),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.mappingId, table.kind, table.value] }),
  ],
);
