import {
  foreignKey,
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

import { RowPolicies } from '#src/platform/services/database/row-policies.ts';
import type { SessionOptions } from '#src/tasks/contracts/session-options/session-options.ts';
import { taskTable } from '#src/tasks/repositories/tasks/tasks-table.ts';
import { workspaceTable } from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

/**
 * The latest report of the models, effort levels and commands a chat's session can use, and the
 * model it is using, one row for each chat that reported. They are kept for each chat because they
 * differ by repository, agent, plugins and account. It belongs to `workspace_id`, its task's
 * workspace, which the row carries so that row-level security reads it without looking up the task.
 * It is deleted with its task.
 */
export const taskSessionOptionsTable = pgTable(
  'task_session_options',
  {
    taskId: uuid('task_id').primaryKey(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaceTable.id, { onDelete: 'cascade' }),
    models: jsonb('models').$type<SessionOptions['models']>().notNull(),
    commands: jsonb('commands').$type<SessionOptions['commands']>().notNull(),
    currentModel: text('current_model'),
    reportedAt: timestamp('reported_at', { withTimezone: true }).notNull(),
  },
  (table) => [
    foreignKey({
      name: 'task_session_options_task_workspace_fk',
      columns: [table.taskId, table.workspaceId],
      foreignColumns: [taskTable.id, taskTable.workspaceId],
    }).onDelete('cascade'),
    index('task_session_options_workspace_task_idx').on(
      table.workspaceId,
      table.taskId,
    ),
    RowPolicies.workspaceRowPolicy('task_session_options_workspace'),
  ],
).enableRLS();
