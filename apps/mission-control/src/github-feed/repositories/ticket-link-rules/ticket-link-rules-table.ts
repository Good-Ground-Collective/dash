import { pgTable, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core';

import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';

/** A ticket key prefix on one GitHub connection and the address template its tickets open at. */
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
    unique('ticket_link_rule_connection_prefix_unique').on(
      table.connectionId,
      table.prefix,
    ),
  ],
);
