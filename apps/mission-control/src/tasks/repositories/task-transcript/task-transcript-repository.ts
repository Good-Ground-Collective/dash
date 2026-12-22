import { and, asc, eq, gt, sql } from 'drizzle-orm';
import { z } from 'zod';

import type { Database } from '#src/platform/services/database/database.ts';
import type {
  NewTranscriptEntry,
  TranscriptEntry,
} from '#src/tasks/contracts/task-transcript.ts';
import { TaskStoreWriteError } from '#src/tasks/errors.ts';
import { taskTranscriptEntryTable } from '#src/tasks/repositories/task-transcript/task-transcript-table.ts';
import { taskTable } from '#src/tasks/repositories/tasks/tasks-table.ts';

const drizzleTaskTranscriptRepositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

export interface TaskTranscriptRepository {
  /** Adds the owner's line after the task's last one and answers it. Lines of one task take turns, so two messages never share a number. */
  appendOwner(props: {
    taskId: string;
    text: string;
    imageIds: string[];
    now: Date;
  }): Promise<TranscriptEntry>;
  /** Stores the bench's finished lines. A line whose `seq` the task already holds changes nothing, so sending a batch again is safe. Answers the lines that were new, in `seq` order. */
  store(props: {
    taskId: string;
    entries: NewTranscriptEntry[];
    now: Date;
  }): Promise<TranscriptEntry[]>;
  /** The task's lines after `afterSeq`, in `seq` order, at most `limit`. */
  page(props: {
    taskId: string;
    afterSeq: number;
    limit: number;
  }): Promise<TranscriptEntry[]>;
}

export class DrizzleTaskTranscriptRepository implements TaskTranscriptRepository {
  private readonly database: Database;

  constructor(
    props: z.input<typeof drizzleTaskTranscriptRepositoryPropsSchema>,
  ) {
    this.database =
      drizzleTaskTranscriptRepositoryPropsSchema.parse(props).database;
  }

  async appendOwner(props: {
    taskId: string;
    text: string;
    imageIds: string[];
    now: Date;
  }): Promise<TranscriptEntry> {
    return this.database.orm.transaction(async (transaction) => {
      await transaction
        .select({ id: taskTable.id })
        .from(taskTable)
        .where(eq(taskTable.id, props.taskId))
        .for('update');
      const [last] = await transaction
        .select({
          seq: sql<number>`coalesce(max(${taskTranscriptEntryTable.seq}), 0)`,
        })
        .from(taskTranscriptEntryTable)
        .where(eq(taskTranscriptEntryTable.taskId, props.taskId));

      const [row] = await transaction
        .insert(taskTranscriptEntryTable)
        .values({
          taskId: props.taskId,
          seq: (last?.seq ?? 0) + 1,
          role: 'owner',
          text: props.text,
          imageIds: props.imageIds,
          createdAt: props.now,
        })
        .returning();
      if (row === undefined) {
        throw new TaskStoreWriteError({ record: 'transcript entry' });
      }
      return row;
    });
  }

  async store(props: {
    taskId: string;
    entries: NewTranscriptEntry[];
    now: Date;
  }): Promise<TranscriptEntry[]> {
    if (props.entries.length === 0) {
      return [];
    }
    return this.database.orm.transaction(async (transaction) => {
      await transaction
        .select({ id: taskTable.id })
        .from(taskTable)
        .where(eq(taskTable.id, props.taskId))
        .for('update');
      const rows = await transaction
        .insert(taskTranscriptEntryTable)
        .values(
          props.entries.map((entry) => ({
            taskId: props.taskId,
            seq: entry.seq,
            role: entry.role,
            text: entry.text,
            toolName: entry.role === 'tool' ? (entry.toolName ?? null) : null,
            createdAt: props.now,
          })),
        )
        .onConflictDoNothing({
          target: [
            taskTranscriptEntryTable.taskId,
            taskTranscriptEntryTable.seq,
          ],
        })
        .returning();
      return rows.toSorted((left, right) => left.seq - right.seq);
    });
  }

  async page(props: {
    taskId: string;
    afterSeq: number;
    limit: number;
  }): Promise<TranscriptEntry[]> {
    return this.database.orm
      .select()
      .from(taskTranscriptEntryTable)
      .where(
        and(
          eq(taskTranscriptEntryTable.taskId, props.taskId),
          gt(taskTranscriptEntryTable.seq, props.afterSeq),
        ),
      )
      .orderBy(asc(taskTranscriptEntryTable.seq))
      .limit(props.limit);
  }
}
