import { pgTable, timestamp, uuid } from 'drizzle-orm/pg-core';

import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import { serviceProfileTable } from '#src/auth/repositories/service-principals/service-principals-table.ts';

/**
 * One row per person who chose a default bench for their research tasks. Removing that bench keeps the row with no default. Deleting the person deletes it.
 */
export const taskSettingsTable = pgTable('task_settings', {
  ownerUserId: uuid('owner_user_id')
    .primaryKey()
    .references(() => userTable.id, { onDelete: 'cascade' }),
  defaultBenchId: uuid('default_bench_id').references(
    () => serviceProfileTable.principalId,
    { onDelete: 'set null' },
  ),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
});
