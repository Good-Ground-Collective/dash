import { boolean, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';
import { ConnectionRowPolicies } from '#src/connections/repositories/connections/connection-row-policies.ts';

/** When Dash last tried to read a guest connection for mentions and how that went, so each connection is read in turn and the next read starts where the last one finished. `windowStartedAt` is, while a read cut short is still being continued, where its window began, so comments written before the resume point on issues it had not reached are still kept; null once a read completes. One row per connection, deleted with it. */
export const mentionSyncTable = pgTable(
  'mention_sync',
  {
    connectionId: uuid('connection_id')
      .primaryKey()
      .references(() => connectionTable.id, { onDelete: 'cascade' }),
    lastAttemptedAt: timestamp('last_attempted_at', {
      withTimezone: true,
    }).notNull(),
    lastSyncedAt: timestamp('last_synced_at', { withTimezone: true }),
    lastError: text('last_error'),
    truncated: boolean('truncated'),
    windowStartedAt: timestamp('window_started_at', { withTimezone: true }),
  },
  (table) => [
    ConnectionRowPolicies.connectionRowPolicy(
      'mention_sync_workspace',
      table.connectionId,
    ),
  ],
).enableRLS();
