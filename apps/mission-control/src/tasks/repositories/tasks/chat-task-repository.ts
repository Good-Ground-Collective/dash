import {
  and,
  asc,
  eq,
  getTableColumns,
  inArray,
  isNotNull,
  isNull,
  lt,
  or,
  sql,
} from 'drizzle-orm';
import { z } from 'zod';

import { serviceProfileTable } from '#src/auth/repositories/service-principals/service-principals-table.ts';
import type { Database } from '#src/platform/services/database/database.ts';
import type { Task } from '#src/tasks/contracts/task.ts';
import type {
  BenchPlace,
  TaskCancelProps,
  TaskPlace,
} from '#src/tasks/contracts/task-operations.ts';
import {
  heldTaskStates,
  openTaskStates,
} from '#src/tasks/definitions/task-states/task-states.ts';
import { MissionPauses } from '#src/tasks/repositories/tasks/mission-pauses.ts';
import { TaskRows } from '#src/tasks/repositories/tasks/task-rows.ts';
import { taskTable } from '#src/tasks/repositories/tasks/tasks-table.ts';

const drizzleChatTaskRepositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

/**
 * What a chat needs of its task row beyond a research task: the owner's request to interrupt, the way back from `resumable`, the close of a chat nobody came back to, and finding the chat a session belongs to.
 */
export interface ChatTaskRepository {
  /** Notes that the held chat was asked to stop its current turn, or returns `null` when it is not the workspace's, not a chat, or not held. Asking again keeps the first time. */
  requestInterrupt(props: TaskCancelProps): Promise<Task | null>;
  /** Whether an interrupt waited under the claim, and clears it, so the bench hears of an interrupt once. */
  takeInterrupt(props: TaskPlace & { claimId: string }): Promise<boolean>;
  /** Queues the `resumable` chat again, with no claim and nothing left of a revocation, and returns it, or returns `null` when it is not the workspace's or not resumable. */
  resume(props: { workspaceId: string; taskId: string }): Promise<Task | null>;
  /**
   * Takes a held mission, or a held chat whose credentials were revoked, off the bench whose lease
   * ended before `leaseExpiredBefore`, keeping its session: it becomes `resumable`, or `cancelled`
   * when a stop or cancel waits. A pause the bench had not heard takes effect. Returns `null` and
   * changes nothing for any other task.
   */
  releaseLapsed(props: {
    taskId: string;
    leaseExpiredBefore: Date;
    now: Date;
  }): Promise<Task | null>;
  /** The `resumable` missions, longest resumable (oldest `resumableAt`) first. */
  resumableMissions(): Promise<Task[]>;
  /** The `resumable` chats other than missions that became so before `cutoff`, oldest first. */
  resumableBefore(cutoff: Date): Promise<Task[]>;
  /**
   * Ends a `resumable` chat that is no mission as `done`, only while it is still resumable and
   * became so before `cutoff`. Returns `null` and changes nothing otherwise, so a message that
   * arrived meanwhile keeps the chat.
   */
  closeIdle(props: {
    taskId: string;
    resumableBefore: Date;
    now: Date;
  }): Promise<Task | null>;
  /** The bench's chats that have not ended, in any open state, oldest first. A `resumable` chat is listed though no bench holds it, so the bench can tell the owner has not closed it. */
  openForBench(bench: BenchPlace): Promise<Task[]>;
  /** The open tasks that ran under the harness session on a bench `benchOwnerUserId` paired, whoever started them, oldest first. */
  openForSession(props: {
    benchOwnerUserId: string;
    sessionId: string;
  }): Promise<Task[]>;
}

export class DrizzleChatTaskRepository implements ChatTaskRepository {
  private readonly database: Database;

  constructor(props: z.input<typeof drizzleChatTaskRepositoryPropsSchema>) {
    this.database = drizzleChatTaskRepositoryPropsSchema.parse(props).database;
  }

  async requestInterrupt(props: TaskCancelProps): Promise<Task | null> {
    const [row] = await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .update(taskTable)
        .set({ interruptRequestedAt: props.now })
        .where(
          and(
            eq(taskTable.id, props.taskId),
            eq(taskTable.workspaceId, props.workspaceId),
            eq(taskTable.kind, 'chat'),
            inArray(taskTable.state, heldTaskStates),
            isNotNull(taskTable.claimId),
          ),
        )
        .returning(),
    );
    return row === undefined ? null : TaskRows.task(row);
  }

  async takeInterrupt(
    props: TaskPlace & { claimId: string },
  ): Promise<boolean> {
    const rows = await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .update(taskTable)
        .set({ interruptRequestedAt: null })
        .where(
          and(
            eq(taskTable.id, props.taskId),
            eq(taskTable.claimId, props.claimId),
            isNotNull(taskTable.interruptRequestedAt),
          ),
        )
        .returning({ id: taskTable.id }),
    );
    return rows.length > 0;
  }

  async resume(props: {
    workspaceId: string;
    taskId: string;
  }): Promise<Task | null> {
    const [row] = await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .update(taskTable)
        .set({
          state: 'queued',
          claimId: null,
          leaseExpiresAt: null,
          resumableAt: null,
          interruptRequestedAt: null,
          credentialsRevokedAt: null,
          jiraAccess: null,
          failureReason: null,
          failureMessage: null,
        })
        .where(
          and(
            eq(taskTable.id, props.taskId),
            eq(taskTable.workspaceId, props.workspaceId),
            eq(taskTable.kind, 'chat'),
            eq(taskTable.state, 'resumable'),
          ),
        )
        .returning(),
    );
    return row === undefined ? null : TaskRows.task(row);
  }

  async releaseLapsed(props: {
    taskId: string;
    leaseExpiredBefore: Date;
    now: Date;
  }): Promise<Task | null> {
    const ending = sql`(${taskTable.stopRequestedAt} is not null or ${taskTable.cancelRequestedAt} is not null)`;
    const now = sql`${props.now.toISOString()}::timestamptz`;
    const [row] = await this.database.system
      .update(taskTable)
      .set({
        state: sql`case when ${ending} then 'cancelled' else 'resumable' end`,
        endedAt: sql`case when ${ending} then ${now} end`,
        resumableAt: sql`case when not ${ending} then ${now} end`,
        claimId: null,
        leaseExpiresAt: null,
        questionId: null,
        interruptRequestedAt: null,
        failureReason: sql`case when ${taskTable.credentialsRevokedAt} is not null and not ${ending} then 'credentials_revoked' else ${taskTable.failureReason} end`,
        ...MissionPauses.settledOnRelease(props.now),
      })
      .where(
        and(
          eq(taskTable.id, props.taskId),
          or(
            isNotNull(taskTable.missionObjectiveId),
            and(
              eq(taskTable.kind, 'chat'),
              isNotNull(taskTable.credentialsRevokedAt),
            ),
          ),
          inArray(taskTable.state, heldTaskStates),
          lt(taskTable.leaseExpiresAt, props.leaseExpiredBefore),
        ),
      )
      .returning();
    return row === undefined ? null : TaskRows.task(row);
  }

  async resumableMissions(): Promise<Task[]> {
    const rows = await this.database.system
      .select()
      .from(taskTable)
      .where(
        and(
          eq(taskTable.state, 'resumable'),
          isNotNull(taskTable.missionObjectiveId),
        ),
      )
      .orderBy(asc(taskTable.resumableAt));
    return rows.map((row) => TaskRows.task(row));
  }

  async resumableBefore(cutoff: Date): Promise<Task[]> {
    const rows = await this.database.system
      .select()
      .from(taskTable)
      .where(
        and(
          eq(taskTable.state, 'resumable'),
          isNull(taskTable.missionObjectiveId),
          lt(taskTable.resumableAt, cutoff),
        ),
      )
      .orderBy(asc(taskTable.resumableAt));
    return rows.map((row) => TaskRows.task(row));
  }

  async closeIdle(props: {
    taskId: string;
    resumableBefore: Date;
    now: Date;
  }): Promise<Task | null> {
    const [row] = await this.database.system
      .update(taskTable)
      .set({
        state: 'done',
        endedAt: props.now,
        credentialsRevokedAt: null,
        failureReason: null,
        claimId: null,
        leaseExpiresAt: null,
        questionId: null,
      })
      .where(
        and(
          eq(taskTable.id, props.taskId),
          eq(taskTable.state, 'resumable'),
          isNull(taskTable.missionObjectiveId),
          lt(taskTable.resumableAt, props.resumableBefore),
        ),
      )
      .returning();
    return row === undefined ? null : TaskRows.task(row);
  }

  async openForSession(props: {
    benchOwnerUserId: string;
    sessionId: string;
  }): Promise<Task[]> {
    const rows = await this.database.system
      .select(getTableColumns(taskTable))
      .from(taskTable)
      .innerJoin(
        serviceProfileTable,
        eq(serviceProfileTable.principalId, taskTable.serviceProfileId),
      )
      .where(
        and(
          eq(serviceProfileTable.ownerUserId, props.benchOwnerUserId),
          eq(taskTable.sessionId, props.sessionId),
          inArray(taskTable.state, openTaskStates),
        ),
      )
      .orderBy(asc(taskTable.queuedAt));
    return rows.map((row) => TaskRows.task(row));
  }

  async openForBench(bench: BenchPlace): Promise<Task[]> {
    const rows = await this.database.inWorkspace(bench.workspaceId, (tx) =>
      tx
        .select()
        .from(taskTable)
        .where(
          and(
            eq(taskTable.serviceProfileId, bench.benchId),
            eq(taskTable.kind, 'chat'),
            inArray(taskTable.state, openTaskStates),
          ),
        )
        .orderBy(asc(taskTable.queuedAt)),
    );
    return rows.map((row) => TaskRows.task(row));
  }
}
