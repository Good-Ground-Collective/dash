import {
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';
import { workspaceTable } from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

/**
 * The email and API token a person gave for one Atlassian site. One per `guest` connection of
 * the `jira` provider, sealed with the Jira token secret, and deleted with the connection.
 *
 * A workspace stores a site and email once; `workspaceId` repeats the connection's workspace so
 * the database can enforce that. `connectedBy` is who added the token. `lastFour` is what the
 * web may show of the token; the token itself never leaves Mission Control.
 */
export const connectionJiraCredentialTable = pgTable(
  'connection_jira_credential',
  {
    connectionId: uuid('connection_id')
      .primaryKey()
      .references(() => connectionTable.id, { onDelete: 'cascade' }),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaceTable.id, { onDelete: 'cascade' }),
    connectedBy: uuid('connected_by')
      .notNull()
      .references(() => userTable.id, { onDelete: 'cascade' }),
    site: text('site').notNull(),
    email: text('email').notNull(),
    sealedToken: text('sealed_token').notNull(),
    lastFour: text('last_four').notNull(),
    checkedAt: timestamp('checked_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex('connection_jira_credential_workspace_site_email_idx').on(
      table.workspaceId,
      table.site,
      table.email,
    ),
  ],
);
