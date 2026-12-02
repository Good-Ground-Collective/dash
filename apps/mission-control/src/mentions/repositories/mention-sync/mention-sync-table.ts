import { boolean, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';

/** When Dash last tried to read a guest connection for mentions and how that went, so each connection is read in turn and the next read starts where the last one finished. One row per connection, deleted with it. */
export const mentionSyncTable = pgTable('mention_sync', {
  connectionId: uuid('connection_id')
    .primaryKey()
    .references(() => connectionTable.id, { onDelete: 'cascade' }),
  lastAttemptedAt: timestamp('last_attempted_at', {
    withTimezone: true,
  }).notNull(),
  lastSyncedAt: timestamp('last_synced_at', { withTimezone: true }),
  lastError: text('last_error'),
  truncated: boolean('truncated'),
});
