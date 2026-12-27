import { isNotNull, isNull, ne, sql, type SQL } from 'drizzle-orm';

import { serviceProfileTable } from '#src/auth/repositories/service-principals/service-principals-table.ts';
import { taskTable } from '#src/tasks/repositories/tasks/tasks-table.ts';

/** The queued work a bench is not given: what its daemon cannot run, work of another workspace, and others' work when the bench is Personal. */
export class UnrunnableTaskExclusions {
  /**
   * Leaves out what the bench's daemon cannot run: chats when `chat` is `false`, agent tasks when
   * `agents` is `false` and tasks with no agent when `personal` is `false`. Whatever the daemon
   * can run, it leaves out a task whose workspace is not its bench's, and other people's tasks,
   * with or without an agent, on a bench its pairer marked Personal.
   */
  static of(capabilities: {
    chat?: boolean;
    agents?: boolean;
    personal?: boolean;
  }): (SQL | undefined)[] {
    return [
      UnrunnableTaskExclusions.onBenchThatTakesIt(),
      capabilities.chat === false ? ne(taskTable.kind, 'chat') : undefined,
      capabilities.agents === false
        ? isNull(taskTable.agentProfileId)
        : undefined,
      capabilities.personal === false
        ? isNotNull(taskTable.agentProfileId)
        : undefined,
    ];
  }

  private static onBenchThatTakesIt(): SQL {
    return sql`exists (select 1 from ${serviceProfileTable} where ${serviceProfileTable.principalId} = ${taskTable.serviceProfileId} and ${serviceProfileTable.workspaceId} = ${taskTable.workspaceId} and (not ${serviceProfileTable.personal} or ${serviceProfileTable.ownerUserId} = ${taskTable.ownerUserId}))`;
  }
}
