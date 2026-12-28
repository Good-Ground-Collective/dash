import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';

import type { ClaudeTokenSelection } from '#src/agent-profiles/services/claude-token-selection/claude-token-selection.ts';
import type { Database } from '#src/platform/services/database/database.ts';
import type { NewTask, Task, TaskLinks } from '#src/tasks/contracts/task.ts';
import type {
  BenchPlace,
  TaskCancelProps,
  TaskClaimProps,
  TaskClaimResult,
  TaskFinishProps,
  TaskFinishResult,
  TaskLeaseResult,
  TaskOfferOptions,
  TaskSweepFailureProps,
  TaskUpdateProps,
  ThreadPlace,
} from '#src/tasks/contracts/task-operations.ts';
import {
  heldTaskStates,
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
import {
  DrizzleTaskSweepRepository,
  type TaskSweepRepository,
} from '#src/tasks/repositories/task-sweeps/task-sweep-repository.ts';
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
    TaskOfferQuery,
    TaskSweepRepository {
  /** The workspace's task, or `null` when the workspace has none with that id. */
  find(props: { workspaceId: string; taskId: string }): Promise<Task | null>;
  /** The task the person started, in whichever workspace it is, or `null`. Only for a person stopping their own work, which they may do from any workspace. */
  findStartedBy(props: {
    ownerUserId: string;
    taskId: string;
  }): Promise<Task | null>;
  /** The thread's tasks, oldest first. */
  listForThread(thread: ThreadPlace): Promise<Task[]>;
  /** The links of the thread's oldest task, or `{}` when the thread has no task. */
  firstLinksForThread(thread: ThreadPlace): Promise<TaskLinks>;
  /** The most recently queued task of each given thread. A thread with no task has no entry. */
  latestForThreads(props: {
    workspaceId: string;
    threadIds: string[];
  }): Promise<Map<string, Task>>;
  /** The thread's most recently ended `done` task, or `null` when none is. */
  latestDone(thread: ThreadPlace): Promise<Task | null>;
  /** The tasks the bench holds, `running` or `waiting_on_you`, which take its slots. A `resumable` chat is not held. */
  held(bench: BenchPlace): Promise<Task[]>;
  /** Notes that the held task was asked to stop (marking it revoked too when `revoked`), or returns `null` when it is not the workspace's or not held. Asking again keeps the first time. */
  requestCancel(props: TaskCancelProps): Promise<Task | null>;
  /** Cancels the task that no bench holds, or returns `null` when it is not the workspace's or not `queued` or `resumable`. */
  cancelQueued(props: TaskCancelProps): Promise<Task | null>;
}

export class DrizzleTaskRepository implements TaskRepository {
  private readonly database: Database;
  private readonly claims: TaskClaimRepository;
  private readonly insertions: TaskInsertionRepository;
  private readonly limits: TaskLimitRepository;
  private readonly offered: TaskOfferQuery;
  private readonly sweeps: TaskSweepRepository;

  constructor(props: z.input<typeof drizzleTaskRepositoryPropsSchema>) {
    const parsed = drizzleTaskRepositoryPropsSchema.parse(props);
    this.database = parsed.database;
    this.claims = new DrizzleTaskClaimRepository(parsed);
    this.insertions = new DrizzleTaskInsertionRepository(parsed);
    this.limits = new DrizzleTaskLimitRepository({ database: this.database });
    this.offered = new DrizzleTaskOfferQuery({ database: this.database });
    this.sweeps = new DrizzleTaskSweepRepository({ database: this.database });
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
    const [row] = await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .select()
        .from(taskTable)
        .where(
          and(
            eq(taskTable.id, props.taskId),
            eq(taskTable.workspaceId, props.workspaceId),
          ),
        ),
    );
    return row === undefined ? null : TaskRows.task(row);
  }

  async findStartedBy(props: {
    ownerUserId: string;
    taskId: string;
  }): Promise<Task | null> {
    const [row] = await this.database.system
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

  async listForThread(thread: ThreadPlace): Promise<Task[]> {
    const rows = await this.database.inWorkspace(thread.workspaceId, (tx) =>
      tx
        .select()
        .from(taskTable)
        .where(eq(taskTable.threadId, thread.threadId))
        .orderBy(asc(taskTable.queuedAt)),
    );
    return rows.map((row) => TaskRows.task(row));
  }

  async firstLinksForThread(thread: ThreadPlace): Promise<TaskLinks> {
    const [row] = await this.database.inWorkspace(thread.workspaceId, (tx) =>
      tx
        .select({ links: taskTable.links })
        .from(taskTable)
        .where(eq(taskTable.threadId, thread.threadId))
        .orderBy(asc(taskTable.queuedAt))
        .limit(1),
    );
    return row?.links ?? {};
  }

  async latestForThreads(props: {
    workspaceId: string;
    threadIds: string[];
  }): Promise<Map<string, Task>> {
    if (props.threadIds.length === 0) {
      return new Map();
    }
    const rows = await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .selectDistinctOn([taskTable.threadId])
        .from(taskTable)
        .where(inArray(taskTable.threadId, props.threadIds))
        .orderBy(taskTable.threadId, desc(taskTable.queuedAt)),
    );
    return new Map(rows.map((row) => [row.threadId, TaskRows.task(row)]));
  }

  async latestDone(thread: ThreadPlace): Promise<Task | null> {
    const [row] = await this.database.inWorkspace(thread.workspaceId, (tx) =>
      tx
        .select()
        .from(taskTable)
        .where(
          and(
            eq(taskTable.threadId, thread.threadId),
            eq(taskTable.state, 'done'),
          ),
        )
        .orderBy(desc(taskTable.endedAt))
        .limit(1),
    );
    return row === undefined ? null : TaskRows.task(row);
  }

  offers(
    bench: BenchPlace,
    limit: number,
    options?: TaskOfferOptions,
  ): Promise<Task[]> {
    return this.offered.offers(bench, limit, options);
  }

  async held(bench: BenchPlace): Promise<Task[]> {
    const rows = await this.database.inWorkspace(bench.workspaceId, (tx) =>
      tx
        .select()
        .from(taskTable)
        .where(
          and(
            eq(taskTable.serviceProfileId, bench.benchId),
            inArray(taskTable.state, heldTaskStates),
          ),
        )
        .orderBy(asc(taskTable.queuedAt)),
    );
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
    const [row] = await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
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
        .returning(),
    );
    return row === undefined ? null : TaskRows.task(row);
  }

  async cancelQueued(props: TaskCancelProps): Promise<Task | null> {
    const [row] = await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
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
        .returning(),
    );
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

  orphaned(): Promise<Task[]> {
    return this.sweeps.orphaned();
  }

  queuedWithBench(): Promise<Task[]> {
    return this.sweeps.queuedWithBench();
  }

  failBySweep(props: TaskSweepFailureProps): Promise<Task | null> {
    return this.sweeps.failBySweep(props);
  }
}
