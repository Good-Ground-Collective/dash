import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import { z } from 'zod';

import type { Database } from '#src/platform/services/database/database.ts';
import type {
  ChatMessage,
  TranscriptEntry,
} from '#src/tasks/contracts/task-transcript.ts';
import { TaskStoreWriteError } from '#src/tasks/errors.ts';
import { taskChatMessageTable } from '#src/tasks/repositories/task-chat-messages/task-chat-messages-table.ts';
import { taskTranscriptEntryTable } from '#src/tasks/repositories/task-transcript/task-transcript-table.ts';
import { TranscriptRows } from '#src/tasks/repositories/task-transcript/transcript-rows.ts';

const drizzleTaskChatMessageRepositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

export interface TaskChatMessageRepository {
  /** Records what the owner said: one line after the task's last in the transcript, and the message that waits for the bench to acknowledge it, in one transaction. Both carry the same `seq`, whichever lines the bench stored before. */
  recordOwnerMessage(props: {
    taskId: string;
    text: string;
    imageIds: string[];
    now: Date;
  }): Promise<{ entry: TranscriptEntry; message: ChatMessage }>;
  /** The task's messages the bench has not acknowledged, oldest first. Reading changes nothing, so a message comes again until it is acknowledged. */
  pending(taskId: string): Promise<ChatMessage[]>;
  /** Marks the task's messages among `ids` as delivered, and answers how many were newly marked. Ids of another task, and ones already marked, count for nothing. */
  acknowledge(props: {
    taskId: string;
    ids: readonly string[];
    now: Date;
  }): Promise<number>;
}

export class DrizzleTaskChatMessageRepository implements TaskChatMessageRepository {
  private readonly database: Database;

  constructor(
    props: z.input<typeof drizzleTaskChatMessageRepositoryPropsSchema>,
  ) {
    this.database =
      drizzleTaskChatMessageRepositoryPropsSchema.parse(props).database;
  }

  async recordOwnerMessage(props: {
    taskId: string;
    text: string;
    imageIds: string[];
    now: Date;
  }): Promise<{ entry: TranscriptEntry; message: ChatMessage }> {
    return this.database.orm.transaction(async (transaction) => {
      const seq =
        (await TranscriptRows.lockAndReadLastSeq(transaction, props.taskId)) +
        1;

      const [entryRow] = await transaction
        .insert(taskTranscriptEntryTable)
        .values({
          taskId: props.taskId,
          seq,
          role: 'owner',
          text: props.text,
          imageIds: props.imageIds,
          createdAt: props.now,
        })
        .returning();
      const [message] = await transaction
        .insert(taskChatMessageTable)
        .values({
          taskId: props.taskId,
          seq,
          text: props.text,
          imageIds: props.imageIds,
          createdAt: props.now,
        })
        .returning();
      if (entryRow === undefined) {
        throw new TaskStoreWriteError({ record: 'transcript entry' });
      }
      if (message === undefined) {
        throw new TaskStoreWriteError({ record: 'chat message' });
      }
      return { entry: TranscriptRows.entryOf(entryRow), message };
    });
  }

  async pending(taskId: string): Promise<ChatMessage[]> {
    return this.database.orm
      .select()
      .from(taskChatMessageTable)
      .where(
        and(
          eq(taskChatMessageTable.taskId, taskId),
          isNull(taskChatMessageTable.ackedAt),
        ),
      )
      .orderBy(
        asc(taskChatMessageTable.seq),
        asc(taskChatMessageTable.createdAt),
      );
  }

  async acknowledge(props: {
    taskId: string;
    ids: readonly string[];
    now: Date;
  }): Promise<number> {
    if (props.ids.length === 0) {
      return 0;
    }
    const rows = await this.database.orm
      .update(taskChatMessageTable)
      .set({ ackedAt: props.now })
      .where(
        and(
          eq(taskChatMessageTable.taskId, props.taskId),
          inArray(taskChatMessageTable.id, [...props.ids]),
          isNull(taskChatMessageTable.ackedAt),
        ),
      )
      .returning({ id: taskChatMessageTable.id });
    return rows.length;
  }
}
