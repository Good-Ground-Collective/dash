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
import { RowPolicies } from '#src/platform/services/database/row-policies.ts';
import { workspaceTable } from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

/**
 * How one workspace maps one GitHub organization or Jira space, named by its scope key. The
 * scope name is what Jira calls the space, null until a read meets it and always for GitHub. The
 * priority and due date fields hold the chosen field's id, a GitHub field's being its name,
 * beside the name it was chosen under. Null until one is chosen, which leaves the tracker's own
 * default: a GitHub issue's `P1`–`P3` labels and no due date, or Jira's Priority and Due date.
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
    scopeName: text('scope_name'),
    priorityField: text('priority_field'),
    priorityFieldName: text('priority_field_name'),
    dueDateField: text('due_date_field'),
    dueDateFieldName: text('due_date_field_name'),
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
    RowPolicies.workspaceRowPolicy('tracker_mapping_workspace'),
  ],
).enableRLS();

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
    RowPolicies.inheritedRowPolicy('tracker_mapping_stage_value_workspace', {
      through: table.mappingId,
      parent: trackerMappingTable,
      parentKey: trackerMappingTable.id,
    }),
  ],
).enableRLS();

/**
 * A value of the priority field placed in a P1, P2 or P3 row. A value is in one row at most, and
 * a value in no row has no priority.
 */
export const trackerMappingPriorityValueTable = pgTable(
  'tracker_mapping_priority_value',
  {
    mappingId: uuid('mapping_id')
      .notNull()
      .references(() => trackerMappingTable.id, { onDelete: 'cascade' }),
    priority: text('priority', { enum: ['P1', 'P2', 'P3'] }).notNull(),
    value: text('value').notNull(),
  },
  (table) => [
    uniqueIndex('tracker_mapping_priority_value_idx').on(
      table.mappingId,
      table.value,
    ),
    RowPolicies.inheritedRowPolicy('tracker_mapping_priority_value_workspace', {
      through: table.mappingId,
      parent: trackerMappingTable,
      parentKey: trackerMappingTable.id,
    }),
  ],
).enableRLS();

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
    RowPolicies.inheritedRowPolicy('tracker_mapping_seen_value_workspace', {
      through: table.mappingId,
      parent: trackerMappingTable,
      parentKey: trackerMappingTable.id,
    }),
  ],
).enableRLS();
