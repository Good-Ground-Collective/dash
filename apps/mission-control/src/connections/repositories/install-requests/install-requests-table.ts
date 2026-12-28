import {
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import { RowPolicies } from '#src/platform/services/database/row-policies.ts';
import { workspaceTable } from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

/**
 * Someone asked an organisation's owners to install the app on this account, through an
 * install link Dash made for it, working in this workspace. Kept until the installation appears to them.
 */
export const installRequestTable = pgTable(
  'install_request',
  {
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaceTable.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => userTable.id, { onDelete: 'cascade' }),
    provider: text('provider').notNull(),
    accountExternalId: text('account_external_id').notNull(),
    requestedAt: timestamp('requested_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    primaryKey({
      name: 'install_request_pk',
      columns: [
        table.workspaceId,
        table.userId,
        table.provider,
        table.accountExternalId,
      ],
    }),
    RowPolicies.workspaceRowPolicy('install_request_workspace'),
  ],
).enableRLS();
