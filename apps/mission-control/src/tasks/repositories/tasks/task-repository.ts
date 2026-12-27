import {
  and,
  asc,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  lt,
  sql,
} from 'drizzle-orm';
import { z } from 'zod';

import type { ClaudeTokenSelection } from '#src/agent-profiles/services/claude-token-selection/claude-token-selection.ts';
import type { Database } from '#src/platform/services/database/database.ts';
import type { NewTask, Task, TaskLinks } from '#src/tasks/contracts/task.ts';
import type {
  TaskCancelProps,
  TaskClaimProps,
  TaskClaimResult,
  TaskFinishProps,
  TaskFinishResult,
  TaskLeaseResult,
  TaskOfferOptions,
  TaskSweepFailureProps,
  TaskUpdateProps,
} from '#src/tasks/contracts/task-operations.ts';
import {
  heldTaskStates,
  openTaskStates,
  unheldTaskStates,
} from '#src/tasks/definitions/task-states/task-states.ts';
import {
  DrizzleTaskClaimRepository,
  type TaskClaimRepository,
} from '#src/tasks/repositories/tasks/task-claim-repository.ts';
import {
  DrizzleTaskOfferQuery,
  type TaskOfferQuery,
} from '#src/tasks/repositories/tasks/task-offer-query.ts';
import {
  DrizzleTaskLimitRepository,
  type TaskLimitRepository,
} from '#src/tasks/repositories/tasks/task-limit-repository.ts';
import { RevocationWrites } from '#src/tasks/repositories/run-endings/revocation-writes.ts';
import { TaskRows } from '#src/tasks/repositories/tasks/task-rows.ts';
import {
  DrizzleTaskInsertionRepository,
  type NewThreadTask,
  type StartedThreadTask,
  type TaskInsertionRepository,
} from '#src/tasks/repositories/task-insertion/task-insertion-repository.ts';
import { taskTable } from '#src/tasks/repositories/tasks/tasks-table.ts';

const drizzleTaskRepositoryPropsSchema = z.object({
  database: z.custom<Database>(),
  claudeTokens: z.custom<Pick<ClaudeTokenSelection, 'choose' | 'chooseOwn'>>(),
});

export interface TaskRepository
  extends
    TaskClaimRepository,
    TaskInsertionRepository,
    TaskLimitRepository,
    TaskOfferQuery {
  /** The workspace's task, or `null` when the workspace has none with that id. */
  find(props: { workspaceId: string; taskId: string }): Promise<Task | null>;
  /** The task the person started, in whichever workspace it is, or `null`. Only for a person stopping their own work, which they may do from any workspace. */
  findStartedBy(props: {
    ownerUserId: string;
    taskId: string;
  }): Promise<Task | null>;
  /** The thread's tasks, oldest first. */
  listForThread(threadId: string): Promise<Task[]>;
  /** The links of the thread's oldest task, or `{}` when the thread has no task. */
  firstLinksForThread(threadId: string): Promise<TaskLinks>;
  /** The most recently queued task of each given thread. A thread with no task has no entry. */
  latestForThreads(threadIds: string[]): Promise<Map<string, Task>>;
  /** The thread's most recently ended `done` task, or `null` when none is. */
  latestDone(threadId: string): Promise<Task | null>;
  /** The tasks the bench holds, `running` or `waiting_on_you`, which take its slots. A `resumable` chat is not held. */
  held(benchId: string): Promise<Task[]>;
  /** Notes that the held task was asked to stop (marking it revoked too when `revoked`), or returns `null` when it is not the workspace's or not held. Asking again keeps the first time. */
  requestCancel(props: TaskCancelProps): Promise<Task | null>;
  /** Cancels the task that no bench holds, or returns `null` when it is not the workspace's or not `queued` or `resumable`. */
  cancelQueued(props: TaskCancelProps): Promise<Task | null>;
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

export class DrizzleTaskRepository implements TaskRepository {
  private readonly database: Database;
  private readonly claims: TaskClaimRepository;
  private readonly insertions: TaskInsertionRepository;
  private readonly limits: TaskLimitRepository;
  private readonly offered: TaskOfferQuery;

  constructor(props: z.input<typeof drizzleTaskRepositoryPropsSchema>) {
    const parsed = drizzleTaskRepositoryPropsSchema.parse(props);
    this.database = parsed.database;
    this.claims = new DrizzleTaskClaimRepository(parsed);
    this.insertions = new DrizzleTaskInsertionRepository(parsed);
    this.limits = new DrizzleTaskLimitRepository({ database: this.database });
    this.offered = new DrizzleTaskOfferQuery({ database: this.database });
  }

  insert(task: NewTask): Promise<Task> {
    return this.insertions.insert(task);
  }

  insertInNewThread(props: NewThreadTask): Promise<StartedThreadTask> {
    return this.insertions.insertInNewThread(props);
  }

  async find(props: {
    workspaceId: string;
    taskId: string;
  }): Promise<Task | null> {
    const [row] = await this.database.orm
      .select()
      .from(taskTable)
      .where(
        and(
          eq(taskTable.id, props.taskId),
          eq(taskTable.workspaceId, props.workspaceId),
        ),
      );
    return row === undefined ? null : TaskRows.task(row);
  }

  async findStartedBy(props: {
    ownerUserId: string;
    taskId: string;
  }): Promise<Task | null> {
    const [row] = await this.database.orm
      .select()
      .from(taskTable)
      .where(
        and(
          eq(taskTable.id, props.taskId),
          eq(taskTable.ownerUserId, props.ownerUserId),
        ),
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

  async firstLinksForThread(threadId: string): Promise<TaskLinks> {
    const [row] = await this.database.orm
      .select({ links: taskTable.links })
      .from(taskTable)
      .where(eq(taskTable.threadId, threadId))
      .orderBy(asc(taskTable.queuedAt))
      .limit(1);
    return row?.links ?? {};
  }

  async latestForThreads(threadIds: string[]): Promise<Map<string, Task>> {
    if (threadIds.length === 0) {
      return new Map();
    }
    const rows = await this.database.orm
      .selectDistinctOn([taskTable.threadId])
      .from(taskTable)
      .where(inArray(taskTable.threadId, threadIds))
      .orderBy(taskTable.threadId, desc(taskTable.queuedAt));
    return new Map(rows.map((row) => [row.threadId, TaskRows.task(row)]));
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

  offers(
    benchId: string,
    limit: number,
    options?: TaskOfferOptions,
  ): Promise<Task[]> {
    return this.offered.offers(benchId, limit, options);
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

  claim(props: TaskClaimProps): Promise<TaskClaimResult> {
    return this.claims.claim(props);
  }

  renew(
    props: Parameters<TaskClaimRepository['renew']>[0],
  ): Promise<TaskLeaseResult> {
    return this.claims.renew(props);
  }

  applyUpdate(props: TaskUpdateProps): Promise<TaskLeaseResult> {
    return this.claims.applyUpdate(props);
  }

  finish(props: TaskFinishProps): Promise<TaskFinishResult> {
    return this.claims.finish(props);
  }

  async requestCancel(props: TaskCancelProps): Promise<Task | null> {
    const [row] = await this.database.orm
      .update(taskTable)
      .set({
        cancelRequestedAt: sql`coalesce(${taskTable.cancelRequestedAt}, ${props.now.toISOString()}::timestamptz)`,
        ...RevocationWrites.asked(props),
      })
      .where(
        and(
          eq(taskTable.id, props.taskId),
          eq(taskTable.workspaceId, props.workspaceId),
          inArray(taskTable.state, heldTaskStates),
        ),
      )
      .returning();
    return row === undefined ? null : TaskRows.task(row);
  }

  async cancelQueued(props: TaskCancelProps): Promise<Task | null> {
    const [row] = await this.database.orm
      .update(taskTable)
      .set({
        state: 'cancelled',
        endedAt: props.now,
        ...RevocationWrites.cancelled(props),
      })
      .where(
        and(
          eq(taskTable.id, props.taskId),
          eq(taskTable.workspaceId, props.workspaceId),
          inArray(taskTable.state, unheldTaskStates),
        ),
      )
      .returning();
    return row === undefined ? null : TaskRows.task(row);
  }

  lapsed(now: Date): Promise<Task[]> {
    return this.limits.lapsed(now);
  }

  overTime(now: Date): Promise<Task[]> {
    return this.limits.overTime(now);
  }

  silent(now: Date): Promise<Task[]> {
    return this.limits.silent(now);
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

  async queuedWithBench(): Promise<Task[]> {
    const rows = await this.database.orm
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
    const [row] = await this.database.orm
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
