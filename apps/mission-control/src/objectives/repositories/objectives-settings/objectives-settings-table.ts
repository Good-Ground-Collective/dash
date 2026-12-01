import { pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';

/**
 * One row per person who has chosen a filter on /objectives. A person with no row sees the
 * default filter. Deleting a person deletes their row.
 */
export const userObjectivesSettingTable = pgTable('user_objectives_setting', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => userTable.id, { onDelete: 'cascade' }),
  show: text('show').array().notNull().default([]),
  priority: text('priority').array().notNull().default([]),
  due: text('due').array().notNull().default([]),
  source: text('source').array().notNull().default([]),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
});
