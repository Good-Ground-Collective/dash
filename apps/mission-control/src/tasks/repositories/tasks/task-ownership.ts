import { and, eq } from 'drizzle-orm';

import type { Transaction } from '#src/platform/services/database/database.ts';
import type { NewTask } from '#src/tasks/contracts/task.ts';
import { TaskOwnershipError } from '#src/tasks/errors.ts';
import { BenchAdmission } from '#src/tasks/repositories/benches/bench-admission.ts';
import { researchThreadTable } from '#src/tasks/repositories/research-threads/research-threads-table.ts';

/** Keeps a task inside its workspace, and off a Personal bench it may not run on: the thread it is filed under and the bench it is queued to must be of the same workspace. */
export class TaskOwnership {
  /** Throws `TaskOwnershipError` when the task's thread is not of its workspace, and as `requireBench` does. */
  static async require(props: {
    transaction: Transaction;
    task: NewTask;
  }): Promise<void> {
    const { transaction, task } = props;
    const [thread] = await transaction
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
    await TaskOwnership.requireBench({ transaction, task });
  }

  /**
   * Throws as `BenchAdmission.require` does for the task's bench, which it holds until the
   * transaction ends. A task with no bench passes.
   */
  static async requireBench(props: {
    transaction: Transaction;
    task: Pick<NewTask, 'workspaceId' | 'benchId' | 'ownerUserId'>;
  }): Promise<void> {
    const { transaction, task } = props;
    if (task.benchId !== null) {
      await BenchAdmission.require({
        transaction,
        workspaceId: task.workspaceId,
        benchId: task.benchId,
        workOwnerId: task.ownerUserId,
      });
    }
  }
}
