import { sql } from 'drizzle-orm';
import {
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';
import { ConnectionRowPolicies } from '#src/connections/repositories/connections/connection-row-policies.ts';

/** A ticket key prefix on one GitHub connection, unique there whatever its letter case, and the address template its tickets open at. */
export const ticketLinkRuleTable = pgTable(
  'ticket_link_rule',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    connectionId: uuid('connection_id')
      .notNull()
      .references(() => connectionTable.id, { onDelete: 'cascade' }),
    prefix: text('prefix').notNull(),
    urlTemplate: text('url_template').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex('ticket_link_rule_connection_prefix_unique').on(
      table.connectionId,
      sql`lower(${table.prefix})`,
    ),
    ConnectionRowPolicies.connectionRowPolicy(
      'ticket_link_rule_workspace',
      table.connectionId,
    ),
  ],
).enableRLS();
