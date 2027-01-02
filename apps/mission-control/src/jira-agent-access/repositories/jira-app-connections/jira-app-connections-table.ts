import {
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import { RowPolicies } from '#src/platform/services/database/row-policies.ts';
import { workspaceTable } from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

/**
 * A workspace's connection to the Dash app on one Jira site, made by an admin of that site. It
 * holds no installation id: the install is the one on this site with this cloud id in the
 * configured app environment, the newest of those in use, so installing the app again under a
 * new id needs no new connection. `connectedBy` is null once the person who connected it is no
 * longer in the workspace.
 */
export const jiraAppConnectionTable = pgTable(
  'jira_app_connection',
  {
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaceTable.id, { onDelete: 'cascade' }),
    site: text('site').notNull(),
    cloudId: text('cloud_id').notNull(),
    connectedBy: uuid('connected_by').references(() => userTable.id, {
      onDelete: 'set null',
    }),
    connectedAt: timestamp('connected_at', { withTimezone: true }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.workspaceId, table.site] }),
    RowPolicies.workspaceRowPolicy('jira_app_connection_workspace'),
  ],
).enableRLS();
