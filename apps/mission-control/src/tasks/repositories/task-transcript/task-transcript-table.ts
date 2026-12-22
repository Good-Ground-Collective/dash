import { sql } from 'drizzle-orm';
import {
  check,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';

import { transcriptRoles } from '#src/tasks/definitions/task-transcript/task-transcript.ts';
import { taskTable } from '#src/tasks/repositories/tasks/tasks-table.ts';

/**
 * What a chat said, in the order it was said: the owner's messages, the agent's finished text and the lines of the tools it ran. `seq` is assigned by Mission Control, orders the entries of one task and is unique within it. A line the bench sent also keeps the number the bench gave it in `bench_seq`, unique within the task, so a bench that sends a line again changes nothing while an owner's line and a bench's line never compete for a number. A tool line keeps the tool's name in `tool_name` and its input in `text`. Streamed text is not kept here, only what the agent finished. It is deleted with its task.
 */
export const taskTranscriptEntryTable = pgTable(
  'task_transcript_entry',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    taskId: uuid('task_id')
      .notNull()
      .references(() => taskTable.id, { onDelete: 'cascade' }),
    seq: integer('seq').notNull(),
    benchSeq: integer('bench_seq'),
    role: text('role', { enum: transcriptRoles }).notNull(),
    text: text('text').notNull(),
    toolName: text('tool_name'),
    imageIds: jsonb('image_ids').$type<string[]>().notNull().default([]),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    unique('task_transcript_entry_task_seq_unique').on(table.taskId, table.seq),
    unique('task_transcript_entry_task_bench_seq_unique').on(
      table.taskId,
      table.benchSeq,
    ),
    check(
      'task_transcript_entry_role_check',
      sql`${table.role} in ('owner', 'agent', 'tool')`,
    ),
  ],
);
