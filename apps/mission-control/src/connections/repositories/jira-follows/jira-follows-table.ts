import {
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';

/**
 * An idea or epic a person follows on one Jira site: Dash reads it, what it is implemented
 * by and its children. Hangs off the site's `guest` connection and is deleted with it. `summary`
 * and `kind` are what the person saw when they chose it, so the list shows without asking Jira.
 */
export const connectionJiraFollowTable = pgTable(
  'connection_jira_follow',
  {
    connectionId: uuid('connection_id')
      .notNull()
      .references(() => connectionTable.id, { onDelete: 'cascade' }),
    issueKey: text('issue_key').notNull(),
    summary: text('summary').notNull(),
    kind: text('kind', { enum: ['idea', 'epic'] }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.connectionId, table.issueKey] })],
);
