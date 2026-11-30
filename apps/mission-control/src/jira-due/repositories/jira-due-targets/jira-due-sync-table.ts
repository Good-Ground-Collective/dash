import { boolean, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';

/** When Dash last tried to read a Jira connection's due issues and how that went, so each connection is read in turn and a rate limit pauses it. One row per connection, deleted with it. */
export const jiraDueSyncTable = pgTable('jira_due_sync', {
  connectionId: uuid('connection_id')
    .primaryKey()
    .references(() => connectionTable.id, { onDelete: 'cascade' }),
  lastAttemptedAt: timestamp('last_attempted_at', {
    withTimezone: true,
  }).notNull(),
  lastSyncedAt: timestamp('last_synced_at', { withTimezone: true }),
  lastError: text('last_error'),
  truncated: boolean('truncated'),
  rateLimitedUntil: timestamp('rate_limited_until', { withTimezone: true }),
});
