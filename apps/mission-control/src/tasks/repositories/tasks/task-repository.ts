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
  TaskSweepFailureProps,
  TaskUpdateProps,
} from '#src/tasks/contracts/task-operations.ts';
import {
  heldTaskStates,
  openTaskStates,
  unheldTaskStates,
} from '#src/tasks/definitions/task-states/task-states.ts';
import { TaskStoreWriteError } from '#src/tasks/errors.ts';
import {
  DrizzleTaskClaimRepository,
  type TaskClaimRepository,
} from '#src/tasks/repositories/tasks/task-claim-repository.ts';
import { UnrunnableTaskExclusions } from '#src/tasks/repositories/tasks/unrunnable-task-exclusions.ts';
import {
  DrizzleTaskLimitRepository,
  type TaskLimitRepository,
} from '#src/tasks/repositories/tasks/task-limit-repository.ts';
import { TaskRows } from '#src/tasks/repositories/tasks/task-rows.ts';
import { TaskOwnership } from '#src/tasks/repositories/tasks/task-ownership.ts';
import { taskTable } from '#src/tasks/repositories/tasks/tasks-table.ts';

const drizzleTaskRepositoryPropsSchema = z.object({
  database: z.custom<Database>(),
  claudeTokens: z.custom<Pick<ClaudeTokenSelection, 'choose'>>(),
});

export interface TaskRepository
  extends TaskClaimRepository, TaskLimitRepository {
  /** Queues a task at its `queuedAt`. Throws `TaskOwnershipError` and stores nothing when the task's bench or thread is not its owner's. A task with no bench is allowed. */
  insert(task: NewTask): Promise<Task>;
  /** The owner's task, or `null` when the owner has none with that id. */
  find(ownerUserId: string, taskId: string): Promise<Task | null>;
  /** The thread's tasks, oldest first. */
  listForThread(threadId: string): Promise<Task[]>;
  /** The links of the thread's oldest task, or `{}` when the thread has no task. */
  firstLinksForThread(threadId: string): Promise<TaskLinks>;
  /** The most recently queued task of each given thread. A thread with no task has no entry. */
  latestForThreads(threadIds: string[]): Promise<Map<string, Task>>;
  /** The thread's most recently ended `done` task, or `null` when none is. */
  latestDone(threadId: string): Promise<Task | null>;
  /** The bench's `queued` tasks, oldest `queuedAt` first, at most `limit`. Chats are left out when `options.chat` is `false`, and agent tasks when `options.agents` is `false`; neither is counted toward anything, and both are offered unless said otherwise. */
  offers(
    benchId: string,
    limit: number,
    options?: { chat?: boolean; agents?: boolean },
  ): Promise<Task[]>;
  /** The tasks the bench holds, `running` or `waiting_on_you`, which take its slots. A `resumable` chat is not held. */
  held(benchId: string): Promise<Task[]>;
  /** Notes that the owner asked their held task to stop, or returns `null` when it is not the owner's or not held. Asking again keeps the first time. */
  requestCancel(props: TaskCancelProps): Promise<Task | null>;
  /** Cancels the owner's task that no bench holds, or returns `null` when it is not the owner's or not `queued` or `resumable`. */
  cancelQueued(props: TaskCancelProps): Promise<Task | null>;
  /** The held tasks whose lease ran out before `now`. */
  lapsed(now: Date): Promise<Task[]>;
  /** The unfinished tasks whose bench was removed. */
  orphaned(): Promise<Task[]>;
  /** The `queued` tasks that have a bench, oldest `queuedAt` first. */
  queuedWithBench(): Promise<Task[]>;
  /** Ends an unfinished task as `failed` or `cancelled` for `reason` and drops its claim, so a late report from the bench finds the lease lost. Returns `null` and changes nothing when the task already ended, or when the lease fence in `props` no longer holds because the bench renewed since the sweep read it. */
  failBySweep(props: TaskSweepFailureProps): Promise<Task | null>;
}

export class DrizzleTaskRepository implements TaskRepository {
  private readonly database: Database;
  private readonly claims: TaskClaimRepository;
  private readonly limits: TaskLimitRepository;

  constructor(props: z.input<typeof drizzleTaskRepositoryPropsSchema>) {
    const parsed = drizzleTaskRepositoryPropsSchema.parse(props);
    this.database = parsed.database;
    this.claims = new DrizzleTaskClaimRepository(parsed);
    this.limits = new DrizzleTaskLimitRepository({ database: this.database });
  }

  async insert(task: NewTask): Promise<Task> {
    await TaskOwnership.require({ database: this.database, task });
    const [row] = await this.database.orm
      .insert(taskTable)
      .values({
        threadId: task.threadId,
        parentTaskId: task.parentTaskId,
        origin: task.origin,
        ownerUserId: task.ownerUserId,
        serviceProfileId: task.benchId,
        benchName: task.benchName,
        agentProfileId: task.agentId,
        kind: task.kind,
        question: task.question,
        repository: task.repository,
        links: task.links,
        queuedAt: task.queuedAt,
      })
      .returning();
    if (row === undefined) {
      throw new TaskStoreWriteError({ record: 'task' });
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

  async offers(
    benchId: string,
    limit: number,
    options: { chat?: boolean; agents?: boolean } = {},
  ): Promise<Task[]> {
    const rows = await this.database.orm
      .select()
      .from(taskTable)
      .where(
        and(
          eq(taskTable.serviceProfileId, benchId),
          eq(taskTable.state, 'queued'),
          ...UnrunnableTaskExclusions.of(options),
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
      })
      .where(
        and(
          eq(taskTable.id, props.taskId),
          eq(taskTable.ownerUserId, props.ownerUserId),
          inArray(taskTable.state, heldTaskStates),
        ),
      )
      .returning();
    return row === undefined ? null : TaskRows.task(row);
  }

  async cancelQueued(props: TaskCancelProps): Promise<Task | null> {
    const [row] = await this.database.orm
      .update(taskTable)
      .set({ state: 'cancelled', endedAt: props.now })
      .where(
        and(
          eq(taskTable.id, props.taskId),
          eq(taskTable.ownerUserId, props.ownerUserId),
          inArray(taskTable.state, unheldTaskStates),
        ),
      )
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
