import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

import type { ReviewPick } from '#src/review-picks/contracts/review-pick-set.ts';

/**
 * The latest run of picking the lines of a pull request worth reading, one row per pull
 * request and shared by everyone who can read it. The key is the GitHub node id the feed
 * carries, shared by every connection that sees the pull request, so there is no foreign key
 * to a pull request row, which is keyed by connection as well. Storing a new run replaces the
 * row, and `headSha` says which commit the lines were picked at.
 */
export const reviewPickSetTable = pgTable(
  'review_pick_set',
  {
    pullRequestNodeId: text('pull_request_node_id').primaryKey(),
    headSha: text('head_sha').notNull(),
    status: text('status').notNull(),
    picks: jsonb('picks').$type<ReviewPick[]>().notNull(),
    truncated: boolean('truncated').notNull(),
    dropped: integer('dropped').notNull().default(0),
    model: text('model'),
    failure: text('failure'),
    pickedAt: timestamp('picked_at', { withTimezone: true }).notNull(),
  },
  (table) => [
    check(
      'review_pick_set_status_check',
      sql`${table.status} in ('picked', 'empty', 'failed')`,
    ),
    check('review_pick_set_dropped_check', sql`${table.dropped} >= 0`),
  ],
);
