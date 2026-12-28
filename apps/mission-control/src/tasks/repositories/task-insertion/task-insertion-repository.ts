import { and, eq } from 'drizzle-orm';
import { z } from 'zod';

import type {
  Database,
  Transaction,
} from '#src/platform/services/database/database.ts';
import type {
  NewResearchThread,
  NewTask,
  ResearchThread,
  Task,
} from '#src/tasks/contracts/task.ts';
import { TaskStoreWriteError } from '#src/tasks/errors.ts';
import { researchThreadTable } from '#src/tasks/repositories/research-threads/research-threads-table.ts';
import { ThreadInsertion } from '#src/tasks/repositories/research-threads/thread-insertion.ts';
import { TaskOwnership } from '#src/tasks/repositories/tasks/task-ownership.ts';
import { TaskRows } from '#src/tasks/repositories/tasks/task-rows.ts';
import { taskTable } from '#src/tasks/repositories/tasks/tasks-table.ts';

/** A thread about to start with its first task, in the task's workspace. */
export interface NewThreadTask {
  thread: Omit<NewResearchThread, 'workspaceId'>;
  task: Omit<NewTask, 'threadId'>;
}

/** A thread as started, with its first task. */
export interface StartedThreadTask {
  thread: ResearchThread;
  task: Task;
}

export interface TaskInsertionRepository {
  /** Queues a task at its `queuedAt`, and reopens its thread then when that was closed as answered. Changes nothing and throws `TaskOwnershipError` when the task's bench or thread is not of its workspace, or `TaskBenchPersonalError` when the bench is Personal and the task's owner did not pair it. A task with no bench is allowed. */
  insert(task: NewTask): Promise<Task>;
  /** Starts a thread in the task's workspace, open, and queues the task as its first, both at the task's `queuedAt`. Stores both or neither, throwing as `insert` does for the bench. */
  insertInNewThread(props: NewThreadTask): Promise<StartedThreadTask>;
}

const drizzleTaskInsertionRepositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

/** Checks that a task may be queued where it is headed and stores it with its thread's change, in one transaction. */
export class DrizzleTaskInsertionRepository implements TaskInsertionRepository {
  private readonly database: Database;

  constructor(
    props: z.input<typeof drizzleTaskInsertionRepositoryPropsSchema>,
  ) {
    this.database =
      drizzleTaskInsertionRepositoryPropsSchema.parse(props).database;
  }

  async insert(task: NewTask): Promise<Task> {
    return this.database.inWorkspace(task.workspaceId, async (transaction) => {
      await TaskOwnership.require({ transaction, task });

      await transaction
        .update(researchThreadTable)
        .set({ status: 'open', updatedAt: task.queuedAt, answeredAt: null })
        .where(
          and(
            eq(researchThreadTable.id, task.threadId),
            eq(researchThreadTable.status, 'answered'),
          ),
        );
      return this.row(transaction, task);
    });
  }

  async insertInNewThread(props: NewThreadTask): Promise<StartedThreadTask> {
    const { task } = props;
    return this.database.inWorkspace(task.workspaceId, async (transaction) => {
      await TaskOwnership.requireBench({ transaction, task });

      const thread = await ThreadInsertion.store({
        executor: transaction,
        thread: { ...props.thread, workspaceId: task.workspaceId },
        now: task.queuedAt,
      });
      return {
        thread,
        task: await this.row(transaction, {
          ...task,
          threadId: thread.id,
        }),
      };
    });
  }

  private async row(transaction: Transaction, task: NewTask): Promise<Task> {
    const [row] = await transaction
      .insert(taskTable)
      .values(TaskRows.values(task))
      .returning();
    if (row === undefined) {
      throw new TaskStoreWriteError({ record: 'task' });
    }
    return TaskRows.task(row);
  }
}
