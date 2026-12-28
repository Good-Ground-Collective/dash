import {
  index,
  pgTable,
  primaryKey,
  timestamp,
  uuid,
  foreignKey,
} from 'drizzle-orm/pg-core';

import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import { serviceProfileTable } from '#src/auth/repositories/service-principals/service-principals-table.ts';
import { RowPolicies } from '#src/platform/services/database/row-policies.ts';
import { workspaceTable } from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

/**
 * One row per person and workspace in which they chose a default bench for their research tasks. Removing that bench keeps the row with no default. Deleting the person or the workspace deletes it.
 */
export const taskSettingsTable = pgTable(
  'task_settings',
  {
    ownerUserId: uuid('owner_user_id')
      .notNull()
      .references(() => userTable.id, { onDelete: 'cascade' }),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaceTable.id, { onDelete: 'cascade' }),
    defaultBenchId: uuid('default_bench_id'),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    foreignKey({
      name: 'task_settings_default_bench_id_workspace_fk',
      columns: [table.defaultBenchId, table.workspaceId],
      foreignColumns: [
        serviceProfileTable.principalId,
        serviceProfileTable.workspaceId,
      ],
    }).onDelete('set null'),
    primaryKey({ columns: [table.ownerUserId, table.workspaceId] }),
    index('task_settings_workspace_id_idx').on(table.workspaceId),
    RowPolicies.workspaceRowPolicy('task_settings_workspace'),
  ],
).enableRLS();
