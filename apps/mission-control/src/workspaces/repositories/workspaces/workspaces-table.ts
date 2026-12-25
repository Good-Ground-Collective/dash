import { sql } from 'drizzle-orm';
import {
  check,
  index,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import {
  type WorkspaceRole,
  workspaceRoleSchema,
} from '#src/workspaces/definitions/workspace-roles/workspace-roles.ts';

/** A group of people, and what they own together. */
export const workspaceTable = pgTable('workspace', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

/** A person's place in a workspace. One person can be in many. */
export const workspaceMemberTable = pgTable(
  'workspace_member',
  {
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaceTable.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => userTable.id, { onDelete: 'cascade' }),
    role: text('role', {
      // SAFETY: The Zod enum is declared with a nonempty literal list.
      enum: workspaceRoleSchema.options as [WorkspaceRole, ...WorkspaceRole[]],
    }).notNull(),
    lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.workspaceId, table.userId] }),
    index('workspace_member_user_id_idx').on(table.userId),
    check(
      'workspace_member_role_check',
      sql`${table.role} in ('owner', 'member')`,
    ),
  ],
);
