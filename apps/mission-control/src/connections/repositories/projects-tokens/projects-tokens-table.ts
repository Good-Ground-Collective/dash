import { pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';
import { ConnectionRowPolicies } from '#src/connections/repositories/connections/connection-row-policies.ts';

/**
 * The personal token a connection's owner added to read the Projects their personal account
 * owns. One per connection, sealed with the Projects token secret, and deleted with the
 * connection. `lastFour` and `scopes` are what the web may show; the token itself never leaves
 * Mission Control.
 */
export const connectionProjectsTokenTable = pgTable(
  'connection_projects_token',
  {
    connectionId: uuid('connection_id')
      .primaryKey()
      .references(() => connectionTable.id, { onDelete: 'cascade' }),
    sealedToken: text('sealed_token').notNull(),
    lastFour: text('last_four').notNull(),
    scopes: text('scopes').array().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    ConnectionRowPolicies.connectionRowPolicy(
      'connection_projects_token_workspace',
      table.connectionId,
    ),
  ],
).enableRLS();
