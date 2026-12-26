import { isNotNull, isNull, ne, sql, type SQL } from 'drizzle-orm';

import { serviceProfileTable } from '#src/auth/repositories/service-principals/service-principals-table.ts';
import { taskTable } from '#src/tasks/repositories/tasks/tasks-table.ts';

/** The queued work a bench is not given: what its daemon cannot run, and work of another workspace. */
export class UnrunnableTaskExclusions {
  /** Leaves out chats when `chat` is `false`, agent tasks when `agents` is `false`, tasks with no agent when `personal` is `false`, and always a task whose workspace is not its bench's. */
  static of(capabilities: {
    chat?: boolean;
    agents?: boolean;
    personal?: boolean;
  }): (SQL | undefined)[] {
    return [
      UnrunnableTaskExclusions.onBenchOfItsWorkspace(),
      capabilities.chat === false ? ne(taskTable.kind, 'chat') : undefined,
      capabilities.agents === false
        ? isNull(taskTable.agentProfileId)
        : undefined,
      capabilities.personal === false
        ? isNotNull(taskTable.agentProfileId)
        : undefined,
    ];
  }

  private static onBenchOfItsWorkspace(): SQL {
    return sql`exists (select 1 from ${serviceProfileTable} where ${serviceProfileTable.principalId} = ${taskTable.serviceProfileId} and ${serviceProfileTable.workspaceId} = ${taskTable.workspaceId})`;
  }
}
