import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import { z } from 'zod';

import type { Database } from '#src/platform/services/database/database.ts';
import type { ChatMessage } from '#src/tasks/contracts/task-transcript.ts';
import { TaskStoreWriteError } from '#src/tasks/errors.ts';
import { taskChatMessageTable } from '#src/tasks/repositories/task-chat-messages/task-chat-messages-table.ts';

const drizzleTaskChatMessageRepositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

export interface TaskChatMessageRepository {
  /** Keeps a message the owner sent, waiting for the bench to acknowledge it. `seq` is the number of the owner's line in the transcript. */
  insert(props: {
    taskId: string;
    seq: number;
    text: string;
    imageIds: string[];
    now: Date;
  }): Promise<ChatMessage>;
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

  async insert(props: {
    taskId: string;
    seq: number;
    text: string;
    imageIds: string[];
    now: Date;
  }): Promise<ChatMessage> {
    const [row] = await this.database.orm
      .insert(taskChatMessageTable)
      .values({
        taskId: props.taskId,
        seq: props.seq,
        text: props.text,
        imageIds: props.imageIds,
        createdAt: props.now,
      })
      .returning();
    if (row === undefined) {
      throw new TaskStoreWriteError({ record: 'chat message' });
    }
    return row;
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
