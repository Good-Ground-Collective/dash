import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';
import { ConnectionRowPolicies } from '#src/connections/repositories/connections/connection-row-policies.ts';

const stateEnum = { enum: ['open', 'closed'] as const };
const stageEnum = {
  enum: ['todo', 'doing', 'review', 'verification', 'done', 'wont_do'] as const,
};
const statusCategoryEnum = {
  enum: ['new', 'indeterminate', 'done'] as const,
};
const priorityEnum = { enum: ['P1', 'P2', 'P3'] as const };
const sandboxEnum = { enum: ['host', 'container'] as const };

/** Columns every objective table repeats. Each call builds fresh columns, as Drizzle needs one per table. */
class ObjectiveColumns {
  static connectionId() {
    return uuid('connection_id')
      .notNull()
      .references(() => connectionTable.id, { onDelete: 'cascade' });
  }

  static syncedAt() {
    return timestamp('synced_at', { withTimezone: true }).notNull();
  }

  static tracked() {
    return {
      connectionId: ObjectiveColumns.connectionId(),
      nodeId: text('node_id').notNull(),
      title: text('title').notNull(),
      url: text('url').notNull(),
      state: text('state', stateEnum).notNull(),
      statusName: text('status_name').notNull(),
      stage: text('stage', stageEnum).notNull(),
      statusCategory: text('status_category', statusCategoryEnum),
      priority: text('priority', priorityEnum),
      scopeKey: text('scope_key'),
      statusLabels: text('status_labels').array(),
      projectStatus: text('project_status'),
      lastActivityAt: timestamp('last_activity_at', {
        withTimezone: true,
      }).notNull(),
      syncedAt: ObjectiveColumns.syncedAt(),
    };
  }
}

/** How the latest reads of a connection's tracker went. `droppedKeys` are the followed keys the last good read could not find, which a Jira site reports. */
export const objectiveSyncTable = pgTable(
  'objective_sync',
  {
    connectionId: uuid('connection_id')
      .primaryKey()
      .references(() => connectionTable.id, { onDelete: 'cascade' }),
    lastSyncedAt: timestamp('last_synced_at', { withTimezone: true }),
    lastAttemptedAt: timestamp('last_attempted_at', {
      withTimezone: true,
    }).notNull(),
    lastError: text('last_error'),
    truncated: boolean('truncated'),
    droppedKeys: text('dropped_keys').array().notNull().default([]),
    rateLimitedUntil: timestamp('rate_limited_until', { withTimezone: true }),
  },
  (table) => [
    ConnectionRowPolicies.connectionRowPolicy(
      'objective_sync_workspace',
      table.connectionId,
    ),
  ],
).enableRLS();

/** A GitHub Project, or another tracker's initiative. */
export const objectiveInitiativeTable = pgTable(
  'objective_initiative',
  {
    ...ObjectiveColumns.tracked(),
    dueDate: date('due_date', { mode: 'string' }),
  },
  (table) => [
    primaryKey({ columns: [table.connectionId, table.nodeId] }),
    ConnectionRowPolicies.connectionRowPolicy(
      'objective_initiative_workspace',
      table.connectionId,
    ),
  ],
).enableRLS();

export const objectiveEpicTable = pgTable(
  'objective_epic',
  {
    ...ObjectiveColumns.tracked(),
    dueDate: date('due_date', { mode: 'string' }),
  },
  (table) => [
    primaryKey({ columns: [table.connectionId, table.nodeId] }),
    ConnectionRowPolicies.connectionRowPolicy(
      'objective_epic_workspace',
      table.connectionId,
    ),
  ],
).enableRLS();

/** Which Projects hold an epic. `position` is the Project's place in the epic's own list, and the first is the one whose Status the tracker read. */
export const objectivePlacementTable = pgTable(
  'objective_placement',
  {
    connectionId: ObjectiveColumns.connectionId(),
    initiativeNodeId: text('initiative_node_id').notNull(),
    epicNodeId: text('epic_node_id').notNull(),
    position: integer('position').notNull().default(0),
    syncedAt: ObjectiveColumns.syncedAt(),
  },
  (table) => [
    primaryKey({
      columns: [table.connectionId, table.initiativeNodeId, table.epicNodeId],
    }),
    ConnectionRowPolicies.connectionRowPolicy(
      'objective_placement_workspace',
      table.connectionId,
    ),
  ],
).enableRLS();

/** An epic's sub-issues, in the epic's order. */
export const objectiveTicketTable = pgTable(
  'objective_ticket',
  {
    ...ObjectiveColumns.tracked(),
    epicNodeId: text('epic_node_id').notNull(),
    position: integer('position').notNull(),
    assignees: text('assignees').array().notNull().default([]),
    dueDate: date('due_date', { mode: 'string' }),
    priorityRaw: text('priority_raw'),
    priorityFieldId: text('priority_field_id'),
    sandbox: text('sandbox', sandboxEnum),
  },
  (table) => [
    primaryKey({ columns: [table.connectionId, table.nodeId] }),
    check(
      'objective_ticket_sandbox_check',
      sql`${table.sandbox} in ('host', 'container')`,
    ),
    ConnectionRowPolicies.connectionRowPolicy(
      'objective_ticket_workspace',
      table.connectionId,
    ),
  ],
).enableRLS();

/** The newest of each kind of activity on a ticket, for an epic's latest update. */
export const objectiveActivityTable = pgTable(
  'objective_activity',
  {
    connectionId: ObjectiveColumns.connectionId(),
    ticketNodeId: text('ticket_node_id').notNull(),
    kind: text('kind', {
      enum: ['ticket_closed', 'pull_request_merged', 'commented'],
    }).notNull(),
    occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull(),
    actor: text('actor'),
    url: text('url').notNull(),
    syncedAt: ObjectiveColumns.syncedAt(),
  },
  (table) => [
    primaryKey({
      columns: [table.connectionId, table.ticketNodeId, table.kind],
    }),
    ConnectionRowPolicies.connectionRowPolicy(
      'objective_activity_workspace',
      table.connectionId,
    ),
  ],
).enableRLS();

/** The description, Engineer and sandbox mark of an initiative or epic, apart from the tracked tables so reading the objectives never loads them. The Engineer columns are all null when the tracker names none. */
export const objectiveDetailTable = pgTable(
  'objective_detail',
  {
    connectionId: ObjectiveColumns.connectionId(),
    nodeId: text('node_id').notNull(),
    level: text('level', { enum: ['initiative', 'epic'] }).notNull(),
    description: text('description'),
    engineerName: text('engineer_name'),
    engineerAvatarUrl: text('engineer_avatar_url'),
    engineerSource: text('engineer_source', {
      enum: ['jira-epic', 'jira-idea', 'github-assignee'],
    }),
    engineerInherited: boolean('engineer_inherited'),
    sandbox: text('sandbox', sandboxEnum),
    syncedAt: ObjectiveColumns.syncedAt(),
  },
  (table) => [
    primaryKey({ columns: [table.connectionId, table.nodeId] }),
    check(
      'objective_detail_sandbox_check',
      sql`${table.sandbox} in ('host', 'container')`,
    ),
    ConnectionRowPolicies.connectionRowPolicy(
      'objective_detail_workspace',
      table.connectionId,
    ),
  ],
).enableRLS();
