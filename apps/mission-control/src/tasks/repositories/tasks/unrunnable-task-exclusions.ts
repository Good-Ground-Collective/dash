import { isNull, ne, type SQL } from 'drizzle-orm';

import { taskTable } from '#src/tasks/repositories/tasks/tasks-table.ts';

/** The queued work a bench is not given because its daemon cannot run it. */
export class UnrunnableTaskExclusions {
  /** Leaves out chats when `chat` is `false`, and agent tasks when `agents` is `false`. */
  static of(capabilities: {
    chat?: boolean;
    agents?: boolean;
  }): (SQL | undefined)[] {
    return [
      capabilities.chat === false ? ne(taskTable.kind, 'chat') : undefined,
      capabilities.agents === false
        ? isNull(taskTable.agentProfileId)
        : undefined,
    ];
  }
}
