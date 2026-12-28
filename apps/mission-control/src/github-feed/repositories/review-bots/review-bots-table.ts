import { pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';
import { ConnectionRowPolicies } from '#src/connections/repositories/connections/connection-row-policies.ts';

/** The logins whose reviews count as bot verdicts on one connection's pull requests. A connection with no row here uses the seed default. */
export const githubConnectionReviewBotsTable = pgTable(
  'github_connection_review_bots',
  {
    connectionId: uuid('connection_id')
      .primaryKey()
      .references(() => connectionTable.id, { onDelete: 'cascade' }),
    logins: text('logins').array().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    ConnectionRowPolicies.connectionRowPolicy(
      'github_connection_review_bots_workspace',
      table.connectionId,
    ),
  ],
).enableRLS();
