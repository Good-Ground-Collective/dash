import { and, asc, eq, inArray, isNotNull, isNull } from 'drizzle-orm';
import { z } from 'zod';

import type { Database } from '#src/platform/services/database/database.ts';
import type { TaskPlace } from '#src/tasks/contracts/task-operations.ts';
import type {
  ChatMessage,
  ChatMessageTake,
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
  /** Records what `authorUserId` said: one line after the task's last in the transcript, and the message that waits for the bench to acknowledge it, in one transaction. Both carry the same `seq`, whichever lines the bench stored before. */
  recordMessage(props: {
    workspaceId: string;
    taskId: string;
    authorUserId: string;
    text: string;
    imageIds: string[];
    sendNow: boolean;
    now: Date;
  }): Promise<{ entry: TranscriptEntry; message: ChatMessage }>;
  /**
   * The task's messages the bench has not acknowledged, oldest first. Reading marks nothing; a
   * bench's fetch goes through `serve`.
   */
  pending(task: TaskPlace): Promise<ChatMessage[]>;
  /**
   * Gives a bench the task's unacknowledged messages, oldest first, and marks `servedAt` on those
   * not yet served, in one transaction. A message already served is not written again and keeps its
   * first `servedAt`. `urgent` gives only those whose `sendNow` is set at the time of the call. A
   * message comes again until it is acknowledged, and one that arrives while the call runs may wait
   * for the next.
   */
  serve(props: {
    workspaceId: string;
    taskId: string;
    take: ChatMessageTake;
    now: Date;
  }): Promise<ChatMessage[]>;
  /**
   * Marks the task's messages among `ids` as delivered, and answers those newly marked. Ids of
   * another task, and ones already marked, count for nothing.
   */
  acknowledge(props: {
    workspaceId: string;
    taskId: string;
    ids: readonly string[];
    now: Date;
  }): Promise<ChatMessage[]>;
  /**
   * Changes the text of a message `authorUserId` sent that a bench has neither fetched nor
   * acknowledged, and of its line in the transcript, in one transaction, and answers the line.
   * `sendNow` also marks the message to be read at once; false leaves the mark as it was. Answers
   * `null`, changing nothing, when the task has no such message of theirs still waiting.
   */
  editWaiting(props: {
    workspaceId: string;
    taskId: string;
    authorUserId: string;
    seq: number;
    text: string;
    sendNow: boolean;
  }): Promise<TranscriptEntry | null>;
}

export class DrizzleTaskChatMessageRepository implements TaskChatMessageRepository {
  private readonly database: Database;

  constructor(
    props: z.input<typeof drizzleTaskChatMessageRepositoryPropsSchema>,
  ) {
    this.database =
      drizzleTaskChatMessageRepositoryPropsSchema.parse(props).database;
  }

  async recordMessage(props: {
    workspaceId: string;
    taskId: string;
    authorUserId: string;
    text: string;
    imageIds: string[];
    sendNow: boolean;
    now: Date;
  }): Promise<{ entry: TranscriptEntry; message: ChatMessage }> {
    return this.database.inWorkspace(props.workspaceId, async (transaction) => {
      const { workspaceId, lastSeq } = await TranscriptRows.lockTranscript(
        transaction,
        props.taskId,
      );
      const seq = lastSeq + 1;

      const [entryRow] = await transaction
        .insert(taskTranscriptEntryTable)
        .values({
          workspaceId,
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
          authorUserId: props.authorUserId,
          imageIds: props.imageIds,
          sendNow: props.sendNow,
          createdAt: props.now,
        })
        .returning();
      if (entryRow === undefined) {
        throw new TaskStoreWriteError({ record: 'transcript entry' });
      }
      if (message === undefined) {
        throw new TaskStoreWriteError({ record: 'chat message' });
      }
      const author = await TranscriptRows.authorOf(
        transaction,
        props.authorUserId,
      );
      return {
        entry: TranscriptRows.entryOf(entryRow, message, author),
        message,
      };
    });
  }

  async pending(task: TaskPlace): Promise<ChatMessage[]> {
    return this.database.inWorkspace(task.workspaceId, (tx) =>
      tx
        .select()
        .from(taskChatMessageTable)
        .where(
          and(
            eq(taskChatMessageTable.taskId, task.taskId),
            isNull(taskChatMessageTable.ackedAt),
          ),
        )
        .orderBy(
          asc(taskChatMessageTable.seq),
          asc(taskChatMessageTable.createdAt),
        ),
    );
  }

  async serve(props: {
    workspaceId: string;
    taskId: string;
    take: ChatMessageTake;
    now: Date;
  }): Promise<ChatMessage[]> {
    const wanted = and(
      eq(taskChatMessageTable.taskId, props.taskId),
      isNull(taskChatMessageTable.ackedAt),
      props.take === 'urgent'
        ? eq(taskChatMessageTable.sendNow, true)
        : undefined,
    );

    return this.database.inWorkspace(props.workspaceId, async (transaction) => {
      await transaction
        .update(taskChatMessageTable)
        .set({ servedAt: props.now })
        .where(and(wanted, isNull(taskChatMessageTable.servedAt)));

      return transaction
        .select()
        .from(taskChatMessageTable)
        .where(and(wanted, isNotNull(taskChatMessageTable.servedAt)))
        .orderBy(
          asc(taskChatMessageTable.seq),
          asc(taskChatMessageTable.createdAt),
        );
    });
  }

  async acknowledge(props: {
    workspaceId: string;
    taskId: string;
    ids: readonly string[];
    now: Date;
  }): Promise<ChatMessage[]> {
    if (props.ids.length === 0) {
      return [];
    }
    return this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .update(taskChatMessageTable)
        .set({ ackedAt: props.now })
        .where(
          and(
            eq(taskChatMessageTable.taskId, props.taskId),
            inArray(taskChatMessageTable.id, [...props.ids]),
            isNull(taskChatMessageTable.ackedAt),
          ),
        )
        .returning(),
    );
  }

  async editWaiting(props: {
    workspaceId: string;
    taskId: string;
    authorUserId: string;
    seq: number;
    text: string;
    sendNow: boolean;
  }): Promise<TranscriptEntry | null> {
    return this.database.inWorkspace(props.workspaceId, async (transaction) => {
      const [message] = await transaction
        .update(taskChatMessageTable)
        .set({
          text: props.text,
          sendNow: props.sendNow ? true : undefined,
        })
        .where(
          and(
            eq(taskChatMessageTable.taskId, props.taskId),
            eq(taskChatMessageTable.seq, props.seq),
            eq(taskChatMessageTable.authorUserId, props.authorUserId),
            isNull(taskChatMessageTable.servedAt),
            isNull(taskChatMessageTable.ackedAt),
          ),
        )
        .returning();
      if (message === undefined) {
        return null;
      }

      const [entryRow] = await transaction
        .update(taskTranscriptEntryTable)
        .set({ text: props.text })
        .where(
          and(
            eq(taskTranscriptEntryTable.taskId, props.taskId),
            eq(taskTranscriptEntryTable.seq, props.seq),
            eq(taskTranscriptEntryTable.role, 'owner'),
          ),
        )
        .returning();
      if (entryRow === undefined) {
        throw new TaskStoreWriteError({ record: 'transcript entry' });
      }
      const author = await TranscriptRows.authorOf(
        transaction,
        props.authorUserId,
      );
      return TranscriptRows.entryOf(entryRow, message, author);
    });
  }
}
