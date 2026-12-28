import { sql } from 'drizzle-orm';
import {
  check,
  index,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';

import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import { RowPolicies } from '#src/platform/services/database/row-policies.ts';
import {
  threadScopeKinds,
  threadStatuses,
} from '#src/tasks/definitions/task-states/task-states.ts';
import { workspaceTable } from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

/**
 * One row per question a person asked, holding every run made to answer it. `owner_user_id` is who started it, and any member of its workspace may follow it up or mark it `answered`. A thread is `open` until then, and a follow-up reopens it. It may be linked to an initiative or epic and to a repository. It belongs to `workspace_id`, and is deleted with its workspace. Colleagues write in it too, so deleting a person who started work there is refused.
 */
export const researchThreadTable = pgTable(
  'research_thread',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaceTable.id, { onDelete: 'cascade' }),
    ownerUserId: uuid('owner_user_id')
      .notNull()
      .references(() => userTable.id, { onDelete: 'restrict' }),
    title: text('title').notNull(),
    status: text('status', { enum: threadStatuses }).notNull().default('open'),
    scopeKind: text('scope_kind', { enum: threadScopeKinds }),
    scopeId: text('scope_id'),
    ticketRef: text('ticket_ref'),
    repository: text('repository'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    answeredAt: timestamp('answered_at', { withTimezone: true }),
  },
  (table) => [
    index('research_thread_owner_updated_idx').on(
      table.ownerUserId,
      table.updatedAt.desc(),
    ),
    index('research_thread_workspace_updated_idx').on(
      table.workspaceId,
      table.updatedAt.desc(),
    ),
    unique('research_thread_id_workspace_id_unique').on(
      table.id,
      table.workspaceId,
    ),
    index('research_thread_scope_idx').on(table.scopeKind, table.scopeId),
    check(
      'research_thread_status_check',
      sql`${table.status} in ('open', 'answered')`,
    ),
    check(
      'research_thread_scope_kind_check',
      sql`${table.scopeKind} is null or ${table.scopeKind} in ('initiative', 'epic')`,
    ),
    RowPolicies.workspaceRowPolicy('research_thread_workspace'),
  ],
).enableRLS();
