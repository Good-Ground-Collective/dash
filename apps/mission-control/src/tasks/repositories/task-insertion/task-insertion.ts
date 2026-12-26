import type { Database } from '#src/platform/services/database/database.ts';
import type { NewTask, Task } from '#src/tasks/contracts/task.ts';
import { TaskStoreWriteError } from '#src/tasks/errors.ts';
import { TaskOwnership } from '#src/tasks/repositories/tasks/task-ownership.ts';
import { TaskRows } from '#src/tasks/repositories/tasks/task-rows.ts';
import { taskTable } from '#src/tasks/repositories/tasks/tasks-table.ts';

/** Checks that a task may be queued where it is headed and stores it, in one transaction. */
export class TaskInsertion {
  /** Throws as `TaskOwnership.require` does, and then stores nothing. */
  static async store(props: {
    database: Database;
    task: NewTask;
  }): Promise<Task> {
    const { database, task } = props;
    return database.orm.transaction(async (transaction) => {
      await TaskOwnership.require({ transaction, task });

      const [row] = await transaction
        .insert(taskTable)
        .values(TaskRows.values(task))
        .returning();
      if (row === undefined) {
        throw new TaskStoreWriteError({ record: 'task' });
      }
      return TaskRows.task(row);
    });
  }
}
