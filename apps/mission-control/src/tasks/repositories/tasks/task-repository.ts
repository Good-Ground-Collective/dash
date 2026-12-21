import { and, asc, desc, eq, inArray, isNull, lt, sql } from 'drizzle-orm';
import { z } from 'zod';

import type { Database } from '#src/platform/services/database/database.ts';
import type { NewTask, Task } from '#src/tasks/contracts/task.ts';
import type {
  TaskClaimResult,
  TaskFinishProps,
  TaskLeaseResult,
  TaskSweepFailureProps,
  TaskUpdateProps,
} from '#src/tasks/contracts/task-operations.ts';
import { taskLimits } from '#src/tasks/definitions/task-limits/task-limits.ts';
import {
  heldTaskStates,
  openTaskStates,
} from '#src/tasks/definitions/task-states/task-states.ts';
import { TaskClaims } from '#src/tasks/repositories/tasks/task-claims.ts';
import { TaskRows } from '#src/tasks/repositories/tasks/task-rows.ts';
import { taskTable } from '#src/tasks/repositories/tasks/tasks-table.ts';

const drizzleTaskRepositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

export interface TaskRepository {
  /** Queues a task at its `queuedAt` and answers it. */
  insert(task: NewTask): Promise<Task>;
  /** The owner's task, or `null` when there is none with that id for that owner. */
  find(ownerUserId: string, taskId: string): Promise<Task | null>;
  /** The thread's tasks, oldest first. */
  listForThread(threadId: string): Promise<Task[]>;
  /** The thread's most recently ended `done` task, or `null` when none is. */
  latestDone(threadId: string): Promise<Task | null>;
  /** The bench's `queued` tasks, oldest `queuedAt` first, at most `limit`. */
  offers(benchId: string, limit: number): Promise<Task[]>;
  /** The tasks the bench holds, `running` or `waiting_on_you`, which take its slots. */
  held(benchId: string): Promise<Task[]>;
  /** Hands the `queued` task to its own bench under a new claim id and a lease of two minutes from `now`. Refuses with `bench_full` when the bench already holds two tasks, and with `unavailable` when the task is not queued for that bench or another claim took it. */
  claim(props: {
    benchId: string;
    taskId: string;
    now: Date;
  }): Promise<TaskClaimResult>;
  /** Extends the lease of a task held under `claimId`, or answers `lease_lost` and changes nothing when the claim is not the task's. */
  renew(props: {
    taskId: string;
    claimId: string;
    now: Date;
  }): Promise<TaskLeaseResult>;
  /** Records a reported state and renews the lease, or answers `lease_lost` and changes nothing when the claim is not the task's. An update whose `seq` is not newer than the last one seen is ignored. */
  applyUpdate(props: TaskUpdateProps): Promise<TaskLeaseResult>;
  /** Ends the task as the bench reported, or answers `lease_lost` and changes nothing when the claim is not the task's. Ending a task again under the same claim answers it as it was ended. */
  finish(props: TaskFinishProps): Promise<TaskLeaseResult>;
  /** Notes that the owner asked a held task to stop, and answers the task, or `null` when it is not held. Asking again keeps the first time. */
  requestCancel(taskId: string, now: Date): Promise<Task | null>;
  /** Cancels a task no bench has taken, and answers it, or `null` when it is not `queued`. */
  cancelQueued(taskId: string, now: Date): Promise<Task | null>;
  /** The held tasks whose lease ran out before `now`. */
  lapsed(now: Date): Promise<Task[]>;
  /** The held tasks that started more than the time limit and one lease before `now`. */
  overTime(now: Date): Promise<Task[]>;
  /** The unfinished tasks whose bench was removed. */
  orphaned(): Promise<Task[]>;
  /** Ends an unfinished task as `failed` or `cancelled` for `reason`, drops its claim so a late report from the bench finds the lease lost, and answers it, or answers `null` when the task already ended. */
  failBySweep(props: TaskSweepFailureProps): Promise<Task | null>;
}

export class DrizzleTaskRepository implements TaskRepository {
  private readonly database: Database;
  private readonly claims: TaskClaims;

  constructor(props: z.input<typeof drizzleTaskRepositoryPropsSchema>) {
    this.database = drizzleTaskRepositoryPropsSchema.parse(props).database;
    this.claims = new TaskClaims({ database: this.database });
  }

  async insert(task: NewTask): Promise<Task> {
    const [row] = await this.database.orm
      .insert(taskTable)
      .values({
        threadId: task.threadId,
        parentTaskId: task.parentTaskId,
        origin: task.origin,
        ownerUserId: task.ownerUserId,
        serviceProfileId: task.benchId,
        benchName: task.benchName,
        kind: task.kind,
        question: task.question,
        repository: task.repository,
        links: task.links,
        queuedAt: task.queuedAt,
      })
      .returning();
    if (row === undefined) {
      throw new TypeError('The insert returned no row.');
    }
    return TaskRows.task(row);
  }

  async find(ownerUserId: string, taskId: string): Promise<Task | null> {
    const [row] = await this.database.orm
      .select()
      .from(taskTable)
      .where(
        and(eq(taskTable.id, taskId), eq(taskTable.ownerUserId, ownerUserId)),
      );
    return row === undefined ? null : TaskRows.task(row);
  }

  async listForThread(threadId: string): Promise<Task[]> {
    const rows = await this.database.orm
      .select()
      .from(taskTable)
      .where(eq(taskTable.threadId, threadId))
      .orderBy(asc(taskTable.queuedAt));
    return rows.map((row) => TaskRows.task(row));
  }

  async latestDone(threadId: string): Promise<Task | null> {
    const [row] = await this.database.orm
      .select()
      .from(taskTable)
      .where(and(eq(taskTable.threadId, threadId), eq(taskTable.state, 'done')))
      .orderBy(desc(taskTable.endedAt))
      .limit(1);
    return row === undefined ? null : TaskRows.task(row);
  }

  async offers(benchId: string, limit: number): Promise<Task[]> {
    const rows = await this.database.orm
      .select()
      .from(taskTable)
      .where(
        and(
          eq(taskTable.serviceProfileId, benchId),
          eq(taskTable.state, 'queued'),
        ),
      )
      .orderBy(asc(taskTable.queuedAt))
      .limit(limit);
    return rows.map((row) => TaskRows.task(row));
  }

  async held(benchId: string): Promise<Task[]> {
    const rows = await this.database.orm
      .select()
      .from(taskTable)
      .where(
        and(
          eq(taskTable.serviceProfileId, benchId),
          inArray(taskTable.state, heldTaskStates),
        ),
      )
      .orderBy(asc(taskTable.queuedAt));
    return rows.map((row) => TaskRows.task(row));
  }

  claim(props: {
    benchId: string;
    taskId: string;
    now: Date;
  }): Promise<TaskClaimResult> {
    return this.claims.claim(props);
  }

  renew(props: {
    taskId: string;
    claimId: string;
    now: Date;
  }): Promise<TaskLeaseResult> {
    return this.claims.renew(props);
  }

  applyUpdate(props: TaskUpdateProps): Promise<TaskLeaseResult> {
    return this.claims.applyUpdate(props);
  }

  finish(props: TaskFinishProps): Promise<TaskLeaseResult> {
    return this.claims.finish(props);
  }

  async requestCancel(taskId: string, now: Date): Promise<Task | null> {
    const [row] = await this.database.orm
      .update(taskTable)
      .set({
        cancelRequestedAt: sql`coalesce(${taskTable.cancelRequestedAt}, ${now.toISOString()}::timestamptz)`,
      })
      .where(
        and(eq(taskTable.id, taskId), inArray(taskTable.state, heldTaskStates)),
      )
      .returning();
    return row === undefined ? null : TaskRows.task(row);
  }

  async cancelQueued(taskId: string, now: Date): Promise<Task | null> {
    const [row] = await this.database.orm
      .update(taskTable)
      .set({ state: 'cancelled', endedAt: now })
      .where(and(eq(taskTable.id, taskId), eq(taskTable.state, 'queued')))
      .returning();
    return row === undefined ? null : TaskRows.task(row);
  }

  async lapsed(now: Date): Promise<Task[]> {
    const rows = await this.database.orm
      .select()
      .from(taskTable)
      .where(
        and(
          inArray(taskTable.state, heldTaskStates),
          lt(taskTable.leaseExpiresAt, now),
        ),
      )
      .orderBy(asc(taskTable.leaseExpiresAt));
    return rows.map((row) => TaskRows.task(row));
  }

  async overTime(now: Date): Promise<Task[]> {
    const startedBefore = new Date(
      now.getTime() - taskLimits.taskTimeLimitMs - taskLimits.leaseTtlMs,
    );
    const rows = await this.database.orm
      .select()
      .from(taskTable)
      .where(
        and(
          inArray(taskTable.state, heldTaskStates),
          lt(taskTable.startedAt, startedBefore),
        ),
      )
      .orderBy(asc(taskTable.startedAt));
    return rows.map((row) => TaskRows.task(row));
  }

  async orphaned(): Promise<Task[]> {
    const rows = await this.database.orm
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

  async failBySweep(props: TaskSweepFailureProps): Promise<Task | null> {
    const [row] = await this.database.orm
      .update(taskTable)
      .set({
        state: props.state,
        failureReason: props.reason,
        endedAt: props.now,
        claimId: null,
        leaseExpiresAt: null,
        questionId: null,
      })
      .where(
        and(
          eq(taskTable.id, props.taskId),
          inArray(taskTable.state, openTaskStates),
        ),
      )
      .returning();
    return row === undefined ? null : TaskRows.task(row);
  }
}
