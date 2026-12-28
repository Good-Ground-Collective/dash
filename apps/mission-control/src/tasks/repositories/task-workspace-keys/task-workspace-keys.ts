import { type AnyPgColumn, foreignKey } from 'drizzle-orm/pg-core';

import { agentProfileTable } from '#src/agent-profiles/repositories/agent-profiles/agent-profiles-table.ts';
import { serviceProfileTable } from '#src/auth/repositories/service-principals/service-principals-table.ts';

/**
 * The columns of a task that name another row of its workspace, and the ones that row names it by.
 */
export interface TaskWorkspaceColumns {
  readonly id: AnyPgColumn;
  readonly workspaceId: AnyPgColumn;
  readonly parentTaskId: AnyPgColumn;
  readonly serviceProfileId: AnyPgColumn;
  readonly agentProfileId: AnyPgColumn;
}

/**
 * The keys that keep a task's parent task, bench and agent profile in the task's workspace. Each
 * sets its column to null when that row is deleted. drizzle cannot say which columns to null, so
 * the migration does: `ON DELETE SET NULL` of the named column alone, never of `workspace_id`.
 */
export class TaskWorkspaceKeys {
  static of(task: TaskWorkspaceColumns) {
    return [
      foreignKey({
        name: 'task_parent_task_id_workspace_fk',
        columns: [task.parentTaskId, task.workspaceId],
        foreignColumns: [task.id, task.workspaceId],
      }).onDelete('set null'),
      foreignKey({
        name: 'task_service_profile_id_workspace_fk',
        columns: [task.serviceProfileId, task.workspaceId],
        foreignColumns: [
          serviceProfileTable.principalId,
          serviceProfileTable.workspaceId,
        ],
      }).onDelete('set null'),
      foreignKey({
        name: 'task_agent_profile_id_workspace_fk',
        columns: [task.agentProfileId, task.workspaceId],
        foreignColumns: [agentProfileTable.id, agentProfileTable.workspaceId],
      }).onDelete('set null'),
    ];
  }
}
