import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

import { RowPolicies } from '#src/platform/services/database/row-policies.ts';
import type { ReviewPick } from '#src/review-picks/contracts/review-pick-set.ts';
import { workspaceTable } from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

/**
 * The latest run of picking the lines of a pull request worth reading, one row per pull
 * request in each workspace and shared by the members of that workspace who can read it. The
 * lines come from a diff read through the workspace's own connections, so no other workspace
 * sees them. The pull request is named by the GitHub node id the feed carries, shared by every
 * connection that sees it, so there is no foreign key to a pull request row, which is keyed by
 * connection as well. Storing a new run replaces the row, and `headSha` says which commit the
 * lines were picked at.
 */
export const reviewPickSetTable = pgTable(
  'review_pick_set',
  {
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaceTable.id, { onDelete: 'cascade' }),
    pullRequestNodeId: text('pull_request_node_id').notNull(),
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
    primaryKey({
      name: 'review_pick_set_pk',
      columns: [table.workspaceId, table.pullRequestNodeId],
    }),
    check(
      'review_pick_set_status_check',
      sql`${table.status} in ('picked', 'empty', 'failed')`,
    ),
    check('review_pick_set_dropped_check', sql`${table.dropped} >= 0`),
    RowPolicies.workspaceRowPolicy('review_pick_set_workspace'),
  ],
).enableRLS();
