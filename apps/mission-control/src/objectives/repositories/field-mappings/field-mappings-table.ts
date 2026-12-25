import { pgTable, primaryKey, text, uuid } from 'drizzle-orm/pg-core';

import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';

const priorityEnum = { enum: ['P1', 'P2', 'P3'] as const };

/**
 * The field a connection's owner chose to hold priority or due date in one scope: a GitHub
 * organization's login or a Jira space's key. A scope without a row keeps what the tracker's
 * reads do by default.
 */
export const trackerFieldChoiceTable = pgTable(
  'tracker_field_choice',
  {
    connectionId: uuid('connection_id')
      .notNull()
      .references(() => connectionTable.id, { onDelete: 'cascade' }),
    scopeNodeId: text('scope_node_id').notNull(),
    kind: text('kind', { enum: ['priority', 'due_date'] }).notNull(),
    fieldId: text('field_id').notNull(),
    fieldName: text('field_name').notNull(),
  },
  (table) => [
    primaryKey({
      columns: [table.connectionId, table.scopeNodeId, table.kind],
    }),
  ],
);

/**
 * Every priority value Dash has met in a field of one scope, with what the default rule gives it
 * and what its owner chose instead. A null override means no choice, so a chosen "no priority" is
 * stored as `none`.
 */
export const trackerPriorityValueTable = pgTable(
  'tracker_priority_value',
  {
    connectionId: uuid('connection_id')
      .notNull()
      .references(() => connectionTable.id, { onDelete: 'cascade' }),
    scopeNodeId: text('scope_node_id').notNull(),
    fieldId: text('field_id').notNull(),
    rawValue: text('raw_value').notNull(),
    defaultPriority: text('default_priority', priorityEnum),
    overridePriority: text('override_priority', {
      enum: [...priorityEnum.enum, 'none'],
    }),
  },
  (table) => [
    primaryKey({
      columns: [
        table.connectionId,
        table.scopeNodeId,
        table.fieldId,
        table.rawValue,
      ],
    }),
  ],
);
