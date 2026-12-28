import {
  index,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import { RowPolicies } from '#src/platform/services/database/row-policies.ts';
import { workspaceTable } from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

/** The first time a person's review was requested on a pull request in a workspace, so picking the lines runs once for each person, pull request and workspace: each workspace keeps picks of its own. The pull request is named by the GitHub node id the feed carries, shared by every connection that sees it. */
export const reviewPickTriggerTable = pgTable(
  'review_pick_trigger',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => userTable.id, { onDelete: 'cascade' }),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaceTable.id, { onDelete: 'cascade' }),
    pullRequestNodeId: text('pull_request_node_id').notNull(),
    firstRequestedAt: timestamp('first_requested_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    primaryKey({
      name: 'review_pick_trigger_pk',
      columns: [table.userId, table.workspaceId, table.pullRequestNodeId],
    }),
    index('review_pick_trigger_workspace_id_idx').on(table.workspaceId),
    RowPolicies.workspaceRowPolicy('review_pick_trigger_workspace'),
  ],
).enableRLS();
