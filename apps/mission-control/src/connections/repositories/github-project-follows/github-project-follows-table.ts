import {
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';
import { ConnectionRowPolicies } from '#src/connections/repositories/connections/connection-row-policies.ts';

/**
 * A GitHub Project followed on one of a workspace's connections: Dash reads it as an
 * initiative. Deleted with the connection. `projectId` is GitHub's node id, which survives a
 * rename; `number`, `title` and `owner` are what was shown when it was chosen, so the
 * list shows without asking GitHub. A connection with no rows reads nothing.
 */
export const connectionGithubProjectFollowTable = pgTable(
  'connection_github_project_follow',
  {
    connectionId: uuid('connection_id')
      .notNull()
      .references(() => connectionTable.id, { onDelete: 'cascade' }),
    projectId: text('project_id').notNull(),
    number: integer('number').notNull(),
    title: text('title').notNull(),
    owner: text('owner').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.connectionId, table.projectId] }),
    ConnectionRowPolicies.connectionRowPolicy(
      'connection_github_project_follow_workspace',
      table.connectionId,
    ),
  ],
).enableRLS();
