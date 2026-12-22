import {
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

import { taskTable } from '#src/tasks/repositories/tasks/tasks-table.ts';

/**
 * A message the owner sent a chat, kept until the bench acknowledges it so a bench that crashes before handing it to the agent is told again. `seq` is the number of the owner's line in the task's transcript. It is deleted with its task.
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
    imageIds: jsonb('image_ids').$type<string[]>().notNull().default([]),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    ackedAt: timestamp('acked_at', { withTimezone: true }),
  },
  (table) => [
    index('task_chat_message_pending_idx').on(
      table.taskId,
      table.ackedAt,
      table.createdAt,
    ),
  ],
);
