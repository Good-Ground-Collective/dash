import { sql } from 'drizzle-orm';
import {
  check,
  index,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import {
  threadScopeKinds,
  threadStatuses,
} from '#src/tasks/definitions/task-states/task-states.ts';

/**
 * One row per question the owner asked, holding every run made to answer it. A thread is `open` until the owner marks it `answered`, and a follow-up reopens it. It may be linked to an initiative or epic and to a repository. It is deleted with its owner.
 */
export const researchThreadTable = pgTable(
  'research_thread',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ownerUserId: uuid('owner_user_id')
      .notNull()
      .references(() => userTable.id, { onDelete: 'cascade' }),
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
    index('research_thread_scope_idx').on(table.scopeKind, table.scopeId),
    check(
      'research_thread_status_check',
      sql`${table.status} in ('open', 'answered')`,
    ),
    check(
      'research_thread_scope_kind_check',
      sql`${table.scopeKind} is null or ${table.scopeKind} in ('initiative', 'epic')`,
    ),
  ],
);
