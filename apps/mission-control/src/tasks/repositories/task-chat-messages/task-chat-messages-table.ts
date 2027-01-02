import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import type { HeldChatMessageSettings } from '#src/tasks/definitions/task-chat-settings/task-chat-settings.ts';
import { taskTable } from '#src/tasks/repositories/tasks/tasks-table.ts';
import { TaskRowPolicies } from '#src/tasks/repositories/task-row-policies/task-row-policies.ts';

/**
 * A message a member of the workspace sent a chat, kept until the bench acknowledges it so a bench
 * that crashes before handing it to the agent is told again. `send_now` marks a message the bench is
 * to read at once. `settings` is the change of model and effort sent with it, or null for none; a
 * message with settings that an urgent fetch serves for the first time takes the fields it names out
 * of the settings of every earlier unacknowledged message, fetched or not. `served_at` is when a
 * bench first fetched it, and `acked_at` when it was handed to the agent. `seq` is the number of the
 * message's line in the task's transcript. `author_user_id` is who sent it, or null once their
 * account is deleted. It is deleted with its task.
 */
export const taskChatMessageTable = pgTable(
  'task_chat_message',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    taskId: uuid('task_id')
      .notNull()
      .references(() => taskTable.id, { onDelete: 'cascade' }),
    seq: integer('seq').notNull(),
    text: text('text').notNull(),
    authorUserId: uuid('author_user_id').references(() => userTable.id, {
      onDelete: 'set null',
    }),
    imageIds: jsonb('image_ids').$type<string[]>().notNull().default([]),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    sendNow: boolean('send_now').notNull().default(false),
    settings: jsonb('settings').$type<HeldChatMessageSettings>(),
    servedAt: timestamp('served_at', { withTimezone: true }),
    ackedAt: timestamp('acked_at', { withTimezone: true }),
  },
  (table) => [
    index('task_chat_message_pending_idx').on(
      table.taskId,
      table.ackedAt,
      table.createdAt,
    ),
    TaskRowPolicies.taskRowPolicy('task_chat_message_workspace', table.taskId),
  ],
).enableRLS();
