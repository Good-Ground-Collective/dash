import { eq, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import type { TranscriptEntry } from '#src/tasks/contracts/task-transcript.ts';
import { TranscriptTaskMissingError } from '#src/tasks/errors.ts';
import type { taskChatMessageTable } from '#src/tasks/repositories/task-chat-messages/task-chat-messages-table.ts';
import { taskTranscriptEntryTable } from '#src/tasks/repositories/task-transcript/task-transcript-table.ts';
import { taskTable } from '#src/tasks/repositories/tasks/tasks-table.ts';

type TaskTransaction = Parameters<
  Parameters<NodePgDatabase['transaction']>[0]
>[0];

/** What the repositories that write a task's transcript share: taking the task's turn, and reading a stored line. */
export class TranscriptRows {
  /**
   * Takes the task's row for update, so writers of one task's transcript take turns, and answers
   * the workspace their lines belong to and the highest `seq` the task holds, or 0. The lock lasts
   * until the transaction ends.
   */
  static async lockTranscript(
    transaction: TaskTransaction,
    taskId: string,
  ): Promise<{ workspaceId: string; lastSeq: number }> {
    const [task] = await transaction
      .select({ workspaceId: taskTable.workspaceId })
      .from(taskTable)
      .where(eq(taskTable.id, taskId))
      .for('update');
    if (task === undefined) {
      throw new TranscriptTaskMissingError({ taskId });
    }
    const [last] = await transaction
      .select({
        seq: sql<number>`coalesce(max(${taskTranscriptEntryTable.seq}), 0)`,
      })
      .from(taskTranscriptEntryTable)
      .where(eq(taskTranscriptEntryTable.taskId, taskId));
    return { workspaceId: task.workspaceId, lastSeq: last?.seq ?? 0 };
  }

  /** The person as a line names them now, or `null` once their account is deleted. */
  static async authorOf(
    transaction: TaskTransaction,
    userId: string,
  ): Promise<TranscriptEntry['author']> {
    const [author] = await transaction
      .select({ userId: userTable.id, name: userTable.name })
      .from(userTable)
      .where(eq(userTable.id, userId));
    return author ?? null;
  }

  static entryOf(
    row: typeof taskTranscriptEntryTable.$inferSelect,
    message: typeof taskChatMessageTable.$inferSelect | null = null,
    author: TranscriptEntry['author'] = null,
  ): TranscriptEntry {
    return {
      id: row.id,
      taskId: row.taskId,
      seq: row.seq,
      role: row.role,
      text: row.text,
      toolName: row.toolName,
      imageIds: row.imageIds,
      createdAt: row.createdAt,
      author,
      sendNow: message?.sendNow ?? null,
      servedAt: message?.servedAt ?? null,
      ackedAt: message?.ackedAt ?? null,
    };
  }
}
