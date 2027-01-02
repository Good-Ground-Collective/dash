import { and, asc, eq, isNull, lt, or, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

import type { ChatMessage } from '#src/tasks/contracts/task-transcript.ts';
import {
  type ChatMessageSettings,
  type HeldChatMessageSettings,
  storedChatMessageSettingsSchema,
} from '#src/tasks/definitions/task-chat-settings/task-chat-settings.ts';
import { taskChatMessageTable } from '#src/tasks/repositories/task-chat-messages/task-chat-messages-table.ts';
import { taskTable } from '#src/tasks/repositories/tasks/tasks-table.ts';

type TaskTransaction = Parameters<
  Parameters<NodePgDatabase['transaction']>[0]
>[0];

type ChatMessageRow = typeof taskChatMessageTable.$inferSelect;

/** What the chat message repository does to rows inside its transactions: reading a stored message, and carrying its settings to the task and the other waiting messages. */
export class ChatMessageRows {
  static message(row: ChatMessageRow): ChatMessage {
    return {
      ...row,
      settings: storedChatMessageSettingsSchema.parse(row.settings),
    };
  }

  /** Adds the message that waits for the bench, and answers its row, or `undefined` when the database gave none back. */
  static async insert(
    transaction: TaskTransaction,
    props: {
      taskId: string;
      seq: number;
      text: string;
      authorUserId: string;
      imageIds: string[];
      sendNow: boolean;
      settings?: ChatMessageSettings | undefined;
      now: Date;
    },
  ): Promise<ChatMessageRow | undefined> {
    const [row] = await transaction
      .insert(taskChatMessageTable)
      .values({
        taskId: props.taskId,
        seq: props.seq,
        text: props.text,
        authorUserId: props.authorUserId,
        imageIds: props.imageIds,
        sendNow: props.sendNow,
        settings: props.settings,
        createdAt: props.now,
      })
      .returning();
    return row;
  }

  /** Stores on the task the fields `settings` names, and answers whether any of them differed. */
  static async changeChat(
    transaction: TaskTransaction,
    props: { taskId: string; settings?: ChatMessageSettings | undefined },
  ): Promise<boolean> {
    const { model, effort } = props.settings ?? {};
    if (model === undefined && effort === undefined) {
      return false;
    }

    const changed = await transaction
      .update(taskTable)
      .set({ model, effort })
      .where(
        and(
          eq(taskTable.id, props.taskId),
          or(
            model === undefined
              ? undefined
              : sql`${taskTable.model} is distinct from ${model}`,
            effort === undefined
              ? undefined
              : sql`${taskTable.effort} is distinct from ${effort}`,
          ),
        ),
      )
      .returning({ id: taskTable.id });
    return changed.length > 0;
  }

  /** Takes the task's unacknowledged messages for update in `seq` order, so two fetches of one chat take turns instead of deadlocking. */
  static async lockWaiting(
    transaction: TaskTransaction,
    taskId: string,
  ): Promise<void> {
    await transaction
      .select({ id: taskChatMessageTable.id })
      .from(taskChatMessageTable)
      .where(
        and(
          eq(taskChatMessageTable.taskId, taskId),
          isNull(taskChatMessageTable.ackedAt),
        ),
      )
      .orderBy(asc(taskChatMessageTable.seq))
      .for('update');
  }

  /** The fields the settings give a value, `null` included. One that a stored value's refusal left `undefined` is not among them. */
  static namedFields(settings: HeldChatMessageSettings | null): string[] {
    return Object.entries(storedChatMessageSettingsSchema.parse(settings) ?? {})
      .filter(([, value]) => value !== undefined)
      .map(([field]) => field);
  }

  /** Takes the fields each of `served` names out of the settings of every earlier unacknowledged message of its task, fetched or not, leaving `null` where no field is left. */
  static async overtake(
    transaction: TaskTransaction,
    served: readonly ChatMessageRow[],
  ): Promise<void> {
    for (const message of served) {
      for (const field of ChatMessageRows.namedFields(message.settings)) {
        await transaction
          .update(taskChatMessageTable)
          .set({
            settings: sql`nullif(${taskChatMessageTable.settings} - ${field}::text, '{}'::jsonb)`,
          })
          .where(
            and(
              eq(taskChatMessageTable.taskId, message.taskId),
              lt(taskChatMessageTable.seq, message.seq),
              isNull(taskChatMessageTable.ackedAt),
              sql`jsonb_typeof(${taskChatMessageTable.settings}) = 'object'`,
            ),
          );
      }
    }
  }
}
