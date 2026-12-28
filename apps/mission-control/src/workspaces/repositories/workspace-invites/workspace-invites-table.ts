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
import { RowPolicies } from '#src/platform/services/database/row-policies.ts';
import {
  type WorkspaceRole,
  workspaceRoleSchema,
} from '#src/workspaces/definitions/workspace-roles/workspace-roles.ts';
import { workspaceTable } from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

/** A single-use link into a workspace with one role. It holds the hash of the link's token, never the token. */
export const workspaceInviteTable = pgTable(
  'workspace_invite',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaceTable.id, { onDelete: 'cascade' }),
    role: text('role', {
      // SAFETY: The Zod enum is declared with a nonempty literal list.
      enum: workspaceRoleSchema.options as [WorkspaceRole, ...WorkspaceRole[]],
    }).notNull(),
    tokenHash: text('token_hash').notNull().unique(),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => userTable.id, { onDelete: 'cascade' }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    usedAt: timestamp('used_at', { withTimezone: true }),
    usedBy: uuid('used_by').references(() => userTable.id, {
      onDelete: 'set null',
    }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index('workspace_invite_workspace_id_idx').on(table.workspaceId),
    check(
      'workspace_invite_role_check',
      sql`${table.role} in ('owner', 'member')`,
    ),
    check(
      'workspace_invite_used_or_revoked_check',
      sql`${table.usedAt} is null or ${table.revokedAt} is null`,
    ),
    RowPolicies.workspaceRowPolicy('workspace_invite_workspace'),
  ],
).enableRLS();
