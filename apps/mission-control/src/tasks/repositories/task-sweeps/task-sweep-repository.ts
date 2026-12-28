import { and, asc, eq, inArray, isNotNull, isNull, lt, sql } from 'drizzle-orm';
import { z } from 'zod';

import type { Database } from '#src/platform/services/database/database.ts';
import type { Task } from '#src/tasks/contracts/task.ts';
import type { TaskSweepFailureProps } from '#src/tasks/contracts/task-operations.ts';
import { openTaskStates } from '#src/tasks/definitions/task-states/task-states.ts';
import { RevocationWrites } from '#src/tasks/repositories/run-endings/revocation-writes.ts';
import { TaskRows } from '#src/tasks/repositories/tasks/task-rows.ts';
import { taskTable } from '#src/tasks/repositories/tasks/tasks-table.ts';

const drizzleTaskSweepRepositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

/** The tasks nobody can finish any more, in every workspace, and how the sweep ends them. */
export interface TaskSweepRepository {
  /** The unfinished tasks whose bench was removed. */
  orphaned(): Promise<Task[]>;
  /** The `queued` tasks that have a bench, oldest `queuedAt` first. */
  queuedWithBench(): Promise<Task[]>;
  /**
   * Ends an unfinished task as `failed` or `cancelled` for `reason` and drops its claim, so a late
   * report from the bench finds the lease lost. A held task whose credentials were revoked ends for
   * that instead, unless its bench is gone: `cancelled` when asked to cancel, else `failed` as
   * `credentials_revoked`. A held chat so marked is never ended here but released by
   * `releaseLapsed`. Returns `null` and changes nothing for it, when the task already ended, or
   * when the lease fence in `props` no longer holds because the bench renewed since the sweep read
   * it.
   */
  failBySweep(props: TaskSweepFailureProps): Promise<Task | null>;
}

export class DrizzleTaskSweepRepository implements TaskSweepRepository {
  private readonly database: Database;

  constructor(props: z.input<typeof drizzleTaskSweepRepositoryPropsSchema>) {
    this.database = drizzleTaskSweepRepositoryPropsSchema.parse(props).database;
  }

  async orphaned(): Promise<Task[]> {
    const rows = await this.database.system
      .select()
      .from(taskTable)
      .where(
        and(
          inArray(taskTable.state, openTaskStates),
          isNull(taskTable.serviceProfileId),
        ),
      )
      .orderBy(asc(taskTable.queuedAt));
    return rows.map((row) => TaskRows.task(row));
  }

  async queuedWithBench(): Promise<Task[]> {
    const rows = await this.database.system
      .select()
      .from(taskTable)
      .where(
        and(
          eq(taskTable.state, 'queued'),
          isNotNull(taskTable.serviceProfileId),
        ),
      )
      .orderBy(asc(taskTable.queuedAt));
    return rows.map((row) => TaskRows.task(row));
  }

  async failBySweep(props: TaskSweepFailureProps): Promise<Task | null> {
    const swept = RevocationWrites.swept(props);
    const [row] = await this.database.system
      .update(taskTable)
      .set({
        ...swept.set,
        endedAt: props.now,
        claimId: null,
        leaseExpiresAt: null,
        questionId: null,
      })
      .where(
        and(
          eq(taskTable.id, props.taskId),
          inArray(taskTable.state, openTaskStates),
          swept.fence,
          props.onlyIfState === undefined
            ? undefined
            : eq(taskTable.state, props.onlyIfState),
          props.leaseExpiredBefore === undefined
            ? undefined
            : lt(taskTable.leaseExpiresAt, props.leaseExpiredBefore),
          props.lastProgressAt === undefined
            ? undefined
            : sql`${taskTable.lastProgressAt} is not distinct from ${props.lastProgressAt?.toISOString() ?? null}::timestamptz`,
        ),
      )
      .returning();
    return row === undefined ? null : TaskRows.task(row);
  }
}
