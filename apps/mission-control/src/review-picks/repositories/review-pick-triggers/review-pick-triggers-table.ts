import {
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';

/** The first time a person's review was requested on a pull request, so picking the lines runs once for each person and pull request. The key is the GitHub node id the feed carries, shared by every connection that sees the pull request. */
export const reviewPickTriggerTable = pgTable(
  'review_pick_trigger',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => userTable.id, { onDelete: 'cascade' }),
    pullRequestNodeId: text('pull_request_node_id').notNull(),
    firstRequestedAt: timestamp('first_requested_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.pullRequestNodeId] })],
);
