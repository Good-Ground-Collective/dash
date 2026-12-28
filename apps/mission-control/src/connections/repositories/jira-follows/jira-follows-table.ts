import {
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';
import { ConnectionRowPolicies } from '#src/connections/repositories/connections/connection-row-policies.ts';

/**
 * An idea or epic followed on one Jira site: Dash reads it, what it is implemented
 * by and its children. Hangs off the site's `guest` connection and is deleted with it. `summary`
 * and `kind` are what was shown when it was chosen, so the list shows without asking Jira.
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
  (table) => [
    primaryKey({ columns: [table.connectionId, table.issueKey] }),
    ConnectionRowPolicies.connectionRowPolicy(
      'connection_jira_follow_workspace',
      table.connectionId,
    ),
  ],
).enableRLS();
