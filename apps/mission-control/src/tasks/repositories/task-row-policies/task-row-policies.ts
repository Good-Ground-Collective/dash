import type { AnyPgColumn } from 'drizzle-orm/pg-core';

import { taskTable } from '#src/tasks/repositories/tasks/tasks-table.ts';
import { RowPolicies } from '#src/platform/services/database/row-policies.ts';

/** The row-level security policy of what belongs to a task. */
export class TaskRowPolicies {
  static taskRowPolicy(name: string, taskId: AnyPgColumn) {
    return RowPolicies.inheritedRowPolicy(name, {
      through: taskId,
      parent: taskTable,
      parentKey: taskTable.id,
    });
  }
}
