import { and, asc, eq, gt, inArray } from 'drizzle-orm';
import { z } from 'zod';

import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import type { Database } from '#src/platform/services/database/database.ts';
import type {
  NewTranscriptEntry,
  TranscriptEntry,
} from '#src/tasks/contracts/task-transcript.ts';
import { taskChatMessageTable } from '#src/tasks/repositories/task-chat-messages/task-chat-messages-table.ts';
import { taskTranscriptEntryTable } from '#src/tasks/repositories/task-transcript/task-transcript-table.ts';
import { TranscriptRows } from '#src/tasks/repositories/task-transcript/transcript-rows.ts';

const drizzleTaskTranscriptRepositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

export interface TaskTranscriptRepository {
  /** Stores the bench's finished lines after the task's last one, numbering them itself, so a bench line never takes the number of an owner's line. A line is identified by the claim it was sent under and the number the bench gave it: a line whose number the task already holds from that claim changes nothing, so sending a batch again is safe, while a later claim of a resumed chat may number its own lines from 1 again. Answers the lines that were new, in `seq` order. */
  store(props: {
    workspaceId: string;
    taskId: string;
    claimId: string;
    entries: NewTranscriptEntry[];
    now: Date;
  }): Promise<TranscriptEntry[]>;
  /** The task's lines after `afterSeq`, in `seq` order, at most `limit`, each message with who sent it as they are named now. */
  page(props: {
    workspaceId: string;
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

  async store(props: {
    workspaceId: string;
    taskId: string;
    claimId: string;
    entries: NewTranscriptEntry[];
    now: Date;
  }): Promise<TranscriptEntry[]> {
    if (props.entries.length === 0) {
      return [];
    }
    return this.database.inWorkspace(props.workspaceId, async (transaction) => {
      const { workspaceId, lastSeq } = await TranscriptRows.lockTranscript(
        transaction,
        props.taskId,
      );
      const held = await transaction
        .select({ benchSeq: taskTranscriptEntryTable.benchSeq })
        .from(taskTranscriptEntryTable)
        .where(
          and(
            eq(taskTranscriptEntryTable.taskId, props.taskId),
            eq(taskTranscriptEntryTable.claimId, props.claimId),
            inArray(
              taskTranscriptEntryTable.benchSeq,
              props.entries.map((entry) => entry.seq),
            ),
          ),
        );
      const heldNumbers = new Set(held.map((row) => row.benchSeq));
      const fresh = [
        ...new Map(props.entries.map((entry) => [entry.seq, entry])).values(),
      ]
        .filter((entry) => !heldNumbers.has(entry.seq))
        .toSorted((left, right) => left.seq - right.seq);
      if (fresh.length === 0) {
        return [];
      }

      const rows = await transaction
        .insert(taskTranscriptEntryTable)
        .values(
          fresh.map((entry, index) => ({
            workspaceId,
            taskId: props.taskId,
            claimId: props.claimId,
            seq: lastSeq + 1 + index,
            benchSeq: entry.seq,
            role: entry.role,
            text: entry.text,
            toolName: entry.role === 'tool' ? (entry.toolName ?? null) : null,
            createdAt: props.now,
          })),
        )
        .returning();
      return rows
        .map((row) => TranscriptRows.entryOf(row))
        .toSorted((left, right) => left.seq - right.seq);
    });
  }

  async page(props: {
    workspaceId: string;
    taskId: string;
    afterSeq: number;
    limit: number;
  }): Promise<TranscriptEntry[]> {
    const rows = await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .select({
          line: taskTranscriptEntryTable,
          message: taskChatMessageTable,
          author: { userId: userTable.id, name: userTable.name },
        })
        .from(taskTranscriptEntryTable)
        .leftJoin(
          taskChatMessageTable,
          and(
            eq(taskChatMessageTable.taskId, taskTranscriptEntryTable.taskId),
            eq(taskChatMessageTable.seq, taskTranscriptEntryTable.seq),
          ),
        )
        .leftJoin(
          userTable,
          eq(userTable.id, taskChatMessageTable.authorUserId),
        )
        .where(
          and(
            eq(taskTranscriptEntryTable.taskId, props.taskId),
            gt(taskTranscriptEntryTable.seq, props.afterSeq),
          ),
        )
        .orderBy(asc(taskTranscriptEntryTable.seq))
        .limit(props.limit),
    );
    return rows.map((row) =>
      TranscriptRows.entryOf(row.line, row.message, row.author),
    );
  }
}
