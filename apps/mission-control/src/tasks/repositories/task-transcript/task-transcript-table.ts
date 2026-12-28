import { sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';

import { RowPolicies } from '#src/platform/services/database/row-policies.ts';
import { transcriptRoles } from '#src/tasks/definitions/task-transcript/task-transcript.ts';
import { taskTable } from '#src/tasks/repositories/tasks/tasks-table.ts';
import { workspaceTable } from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

/**
 * What a chat said, in the order it was said: members' messages, the agent's finished text and the
 * lines of the tools it ran. `seq` is assigned by Mission Control, orders the entries of one task
 * and is unique within it. A line the bench sent also keeps the claim it was sent under in
 * `claim_id` and the number the bench gave it in `bench_seq`, unique within the task and claim, so
 * a bench that sends a line again changes nothing, while a later claim of a resumed chat, whose
 * runner numbers its own lines from the start, never collides with an earlier one and an owner's
 * line and a bench's line never compete for a number. `claim_id` has no foreign key because a
 * task's claim id is not a stable key; owner lines have none. A tool line keeps the tool's name in
 * `tool_name` and its input in `text`. Streamed text is not kept here, only what the agent
 * finished. It belongs to `workspace_id`, its task's workspace, which the row carries so that
 * row-level security reads it without looking up the task. It is deleted with its task.
 */
export const taskTranscriptEntryTable = pgTable(
  'task_transcript_entry',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaceTable.id, { onDelete: 'cascade' }),
    taskId: uuid('task_id').notNull(),
    seq: integer('seq').notNull(),
    claimId: uuid('claim_id'),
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
    foreignKey({
      name: 'task_transcript_entry_task_workspace_fk',
      columns: [table.taskId, table.workspaceId],
      foreignColumns: [taskTable.id, taskTable.workspaceId],
    }).onDelete('cascade'),
    index('task_transcript_entry_workspace_task_seq_idx').on(
      table.workspaceId,
      table.taskId,
      table.seq,
    ),
    unique('task_transcript_entry_task_seq_unique').on(table.taskId, table.seq),
    unique('task_transcript_entry_task_claim_bench_seq_unique').on(
      table.taskId,
      table.claimId,
      table.benchSeq,
    ),
    check(
      'task_transcript_entry_role_check',
      sql`${table.role} in ('owner', 'agent', 'tool')`,
    ),
    RowPolicies.workspaceRowPolicy('task_transcript_entry_workspace'),
  ],
).enableRLS();
