import { boolean, pgTable, timestamp, uuid } from 'drizzle-orm/pg-core';

import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';

/**
 * Each person's earlier I’m away choice, which nothing reads or writes. It stays for one release,
 * because migrations run while the previous version, which still uses it, is serving.
 */
export const userPresenceTable = pgTable('user_presence', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => userTable.id, { onDelete: 'cascade' }),
  away: boolean('away').notNull().default(false),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
});
