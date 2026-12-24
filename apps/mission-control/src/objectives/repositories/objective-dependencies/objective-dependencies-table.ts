import {
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';

/**
 * Which ticket blocks which, for tickets a connection stores. Each good read replaces them whole.
 */
export const objectiveDependencyTable = pgTable(
  'objective_ticket_dependency',
  {
    connectionId: uuid('connection_id')
      .notNull()
      .references(() => connectionTable.id, { onDelete: 'cascade' }),
    ticketNodeId: text('ticket_node_id').notNull(),
    blockedByNodeId: text('blocked_by_node_id').notNull(),
    syncedAt: timestamp('synced_at', { withTimezone: true }).notNull(),
  },
  (table) => [
    primaryKey({
      columns: [table.connectionId, table.ticketNodeId, table.blockedByNodeId],
    }),
  ],
);
