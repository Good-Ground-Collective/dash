import { and, eq, inArray } from 'drizzle-orm';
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
import { openTaskStates } from '#src/tasks/definitions/task-states/task-states.ts';
import {
  PreparationChatAlreadyOpenError,
  TaskStoreWriteError,
} from '#src/tasks/errors.ts';
import { researchThreadTable } from '#src/tasks/repositories/research-threads/research-threads-table.ts';
import { ThreadInsertion } from '#src/tasks/repositories/research-threads/thread-insertion.ts';
import { TaskOwnership } from '#src/tasks/repositories/tasks/task-ownership.ts';
import { TaskRows } from '#src/tasks/repositories/tasks/task-rows.ts';
import { taskTable } from '#src/tasks/repositories/tasks/tasks-table.ts';

/** Postgres's unique_violation on the one-open-preparation-chat index, as node-postgres reports it under Drizzle's query error. */
const openPreparationViolationSchema = z.object({
  cause: z.object({
    code: z.literal('23505'),
    constraint: z.literal('task_open_preparation_idx'),
  }),
});

/** How many times a preparation chat is inserted while the index refuses it and no open chat is found. */
const preparationInsertAttempts = 3;

/** A preparation chat about to be queued. */
type NewPreparationTask = NewTask & { preparationObjectiveId: string };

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
  /** Queues a task at its `queuedAt`, and reopens its thread then when that was closed as answered. Changes nothing and throws `TaskOwnershipError` when the task's bench or thread is not of its workspace, or `TaskBenchPersonalError` when the bench is Personal and the task's owner did not pair it. A task with no bench is allowed. Changes nothing and throws `PreparationChatAlreadyOpenError`, naming the open chat, when the task prepares an objective that an unended chat of its workspace already prepares. */
  insert(task: NewTask): Promise<Task>;
  /** Starts a thread in the task's workspace, open, and queues the task as its first, both at the task's `queuedAt`. Stores both or neither, throwing as `insert` does for the bench and for an open preparation chat. */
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
      return this.storeTask(transaction, task);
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
        task: await this.storeTask(transaction, {
          ...task,
          threadId: thread.id,
        }),
      };
    });
  }

  private async storeTask(
    transaction: Transaction,
    task: NewTask,
  ): Promise<Task> {
    const { preparationObjectiveId } = task;
    return preparationObjectiveId === undefined
      ? this.insertTaskRow(transaction, task)
      : this.storePreparationTask(transaction, {
          ...task,
          preparationObjectiveId,
        });
  }

  /**
   * The insert runs under a savepoint, so the transaction can still read after it is refused. A
   * refusal with no open chat to name, as when that chat has just ended, is tried again, and the
   * last attempt's error is thrown.
   */
  private async storePreparationTask(
    transaction: Transaction,
    task: NewPreparationTask,
    attempt = 1,
  ): Promise<Task> {
    try {
      return await transaction.transaction((savepoint) =>
        this.insertTaskRow(savepoint, task),
      );
    } catch (error) {
      if (!openPreparationViolationSchema.safeParse(error).success) {
        throw error;
      }

      const open = await this.openPreparation(transaction, task);
      if (open !== undefined) {
        throw new PreparationChatAlreadyOpenError(open);
      }

      if (attempt === preparationInsertAttempts) {
        throw error;
      }
      return this.storePreparationTask(transaction, task, attempt + 1);
    }
  }

  /** The unended preparation chat that blocked the insert, or `undefined` when it has ended since. */
  private async openPreparation(
    transaction: Transaction,
    task: NewPreparationTask,
  ): Promise<{ threadId: string; taskId: string } | undefined> {
    const [open] = await transaction
      .select({ threadId: taskTable.threadId, taskId: taskTable.id })
      .from(taskTable)
      .where(
        and(
          eq(taskTable.workspaceId, task.workspaceId),
          eq(taskTable.preparationObjectiveId, task.preparationObjectiveId),
          inArray(taskTable.state, openTaskStates),
        ),
      );
    return open;
  }

  private async insertTaskRow(
    transaction: Transaction,
    task: NewTask,
  ): Promise<Task> {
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
