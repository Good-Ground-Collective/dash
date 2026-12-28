import { pgTable, timestamp, uuid } from 'drizzle-orm/pg-core';

import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';
import { ConnectionRowPolicies } from '#src/connections/repositories/connections/connection-row-policies.ts';

/** Until when no read of a connection should start, because a provider's rate limit for its credential is used up. One row per connection, whichever read hit the limit, deleted with the connection. */
export const connectionRateLimitPauseTable = pgTable(
  'connection_rate_limit_pause',
  {
    connectionId: uuid('connection_id')
      .primaryKey()
      .references(() => connectionTable.id, { onDelete: 'cascade' }),
    pausedUntil: timestamp('paused_until', { withTimezone: true }).notNull(),
  },
  (table) => [
    ConnectionRowPolicies.connectionRowPolicy(
      'connection_rate_limit_pause_workspace',
      table.connectionId,
    ),
  ],
).enableRLS();
