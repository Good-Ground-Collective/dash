import {
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';

/** A review request a person set aside until `snoozedUntil`, or until the pull request's head moves off `headSha`. The key is the GitHub node id the feed item carries, shared by every connection that sees the pull request. */
export const githubReviewSnoozeTable = pgTable(
  'github_review_snooze',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => userTable.id, { onDelete: 'cascade' }),
    pullRequestNodeId: text('pull_request_node_id').notNull(),
    headSha: text('head_sha').notNull(),
    snoozedUntil: timestamp('snoozed_until', { withTimezone: true }).notNull(),
    snoozedAt: timestamp('snoozed_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.pullRequestNodeId] })],
);
