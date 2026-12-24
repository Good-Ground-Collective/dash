import { and, eq, exists, isNotNull, isNull, or, type SQL } from 'drizzle-orm';
import { QueryBuilder } from 'drizzle-orm/pg-core';

import { taskChatMessageTable } from '#src/tasks/repositories/task-chat-messages/task-chat-messages-table.ts';
import { taskTable } from '#src/tasks/repositories/tasks/tasks-table.ts';

/** The queued work a bench is not given because its owner paused it. */
export class PausedMissionExclusion {
  /**
   * Keeps a paused task off its bench until the owner resumes it. One with an owner message the
   * bench has not acknowledged is let through, so the owner can talk to it.
   */
  static of(): SQL | undefined {
    const unreadMessage = new QueryBuilder()
      .select({ id: taskChatMessageTable.id })
      .from(taskChatMessageTable)
      .where(
        and(
          eq(taskChatMessageTable.taskId, taskTable.id),
          isNull(taskChatMessageTable.ackedAt),
        ),
      );
    return or(
      isNull(taskTable.pausedAt),
      isNotNull(taskTable.resumeRequestedAt),
      exists(unreadMessage),
    );
  }
}
