import { isNull, ne, sql, type SQL } from 'drizzle-orm';

import { serviceProfileTable } from '#src/auth/repositories/service-principals/service-principals-table.ts';
import { taskTable } from '#src/tasks/repositories/tasks/tasks-table.ts';

/** The queued work a bench is not given: what its daemon cannot run, work of another workspace, and others' work when the bench is Personal. */
export class UnrunnableTaskExclusions {
  /** Leaves out chats when `chat` is `false`, agent tasks when `agents` is `false`, and always a task whose workspace is not its bench's, or whose bench is Personal and was not paired by the task's owner. */
  static of(capabilities: {
    chat?: boolean;
    agents?: boolean;
  }): (SQL | undefined)[] {
    return [
      UnrunnableTaskExclusions.onBenchOfItsWorkspace(),
      capabilities.chat === false ? ne(taskTable.kind, 'chat') : undefined,
      capabilities.agents === false
        ? isNull(taskTable.agentProfileId)
        : undefined,
    ];
  }

  private static onBenchOfItsWorkspace(): SQL {
    return sql`exists (select 1 from ${serviceProfileTable} where ${serviceProfileTable.principalId} = ${taskTable.serviceProfileId} and ${serviceProfileTable.workspaceId} = ${taskTable.workspaceId} and (not ${serviceProfileTable.personal} or ${serviceProfileTable.ownerUserId} = ${taskTable.ownerUserId}))`;
  }
}
