import { boolean, pgTable, timestamp, uuid } from 'drizzle-orm/pg-core';

import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';

/**
 * One row per person who has switched I’m away at least once. A person with no row is not away.
 * Deleting a person deletes their row.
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
