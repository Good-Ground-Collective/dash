import { and, eq } from 'drizzle-orm';

import type { Database } from '#src/platform/services/database/database.ts';
import type { NewTask } from '#src/tasks/contracts/task.ts';
import { TaskOwnershipError } from '#src/tasks/errors.ts';
import { BenchOwnership } from '#src/tasks/repositories/benches/bench-ownership.ts';
import { researchThreadTable } from '#src/tasks/repositories/research-threads/research-threads-table.ts';

/** Keeps a task inside its workspace: the thread it is filed under and the bench it is queued to must be of the same one. */
export class TaskOwnership {
  /**
   * Throws `TaskOwnershipError` when the task's thread or bench is not of its workspace. Both workspaces are fixed when their rows are made, so a check before the insert cannot go stale. A task with no bench passes.
   */
  static async require(props: {
    database: Database;
    task: NewTask;
  }): Promise<void> {
    const { database, task } = props;
    const [thread] = await database.orm
      .select({ id: researchThreadTable.id })
      .from(researchThreadTable)
      .where(
        and(
          eq(researchThreadTable.id, task.threadId),
          eq(researchThreadTable.workspaceId, task.workspaceId),
        ),
      );
    if (thread === undefined) {
      throw new TaskOwnershipError({ subject: 'thread' });
    }
    if (
      task.benchId !== null &&
      !(await BenchOwnership.owns({
        database,
        workspaceId: task.workspaceId,
        benchId: task.benchId,
      }))
    ) {
      throw new TaskOwnershipError({ subject: 'bench' });
    }
  }
}
