import { boolean, pgTable, timestamp, uuid } from 'drizzle-orm/pg-core';

import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';

/**
 * One row per person who has chosen whether their agents' sessions get one-line summaries. A
 * person with no row has summaries off. Deleting a person deletes their row.
 */
export const userSummarySettingTable = pgTable('user_summary_setting', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => userTable.id, { onDelete: 'cascade' }),
  enabled: boolean('enabled').notNull().default(false),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
});
