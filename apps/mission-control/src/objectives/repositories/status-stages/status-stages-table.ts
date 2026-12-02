import {
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';

const stageEnum = {
  enum: ['todo', 'doing', 'review', 'done', 'wont_do'] as const,
};

/**
 * Every status name a connection's tracker has reported, with the stage Dash's default rules
 * give it and the stage its owner chose instead, if any. A Jira site keeps one list for the
 * whole site, with an empty `scopeNodeId`; a GitHub Project has its own Status field, so each
 * Project keeps a list under its node id.
 */
export const trackerStatusStageTable = pgTable(
  'tracker_status_stage',
  {
    connectionId: uuid('connection_id')
      .notNull()
      .references(() => connectionTable.id, { onDelete: 'cascade' }),
    scopeNodeId: text('scope_node_id').notNull(),
    statusName: text('status_name').notNull(),
    defaultStage: text('default_stage', stageEnum).notNull(),
    overrideStage: text('override_stage', stageEnum),
    seenAt: timestamp('seen_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({
      columns: [table.connectionId, table.scopeNodeId, table.statusName],
    }),
  ],
);
