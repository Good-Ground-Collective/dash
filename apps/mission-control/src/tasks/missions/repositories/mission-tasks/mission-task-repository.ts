import { and, desc, eq, inArray, sql } from 'drizzle-orm';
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
import type { TaskMission } from '#src/tasks/contracts/task-mission.ts';
import { openTaskStates } from '#src/tasks/definitions/task-states/task-states.ts';
import { TaskStoreWriteError } from '#src/tasks/errors.ts';
import { BenchAdmission } from '#src/tasks/repositories/benches/bench-admission.ts';
import { ThreadInsertion } from '#src/tasks/repositories/research-threads/thread-insertion.ts';
import { TaskRows } from '#src/tasks/repositories/tasks/task-rows.ts';
import { taskTable } from '#src/tasks/repositories/tasks/tasks-table.ts';

/** Postgres's unique_violation on the one-open-mission index, as node-postgres reports it under Drizzle's query error. */
const openMissionViolationSchema = z.object({
  cause: z.object({
    code: z.literal('23505'),
    constraint: z.literal('task_open_mission_idx'),
  }),
});

/** A mission about to start: its thread, and its task before the thread has an id. */
export interface NewMission {
  thread: NewResearchThread;
  task: Omit<NewTask, 'threadId' | 'mission'> & { mission: TaskMission };
  now: Date;
}

export type MissionTaskStart =
  | { kind: 'started'; thread: ResearchThread; task: Task }
  | { kind: 'already_running'; threadId: string; taskId: string };

export interface MissionTaskRepository {
  /**
   * Stores the mission's thread and queued task together, or neither. `already_running` names the
   * unended mission of the mission's workspace on the objective when there is one, whoever started
   * it: a mission's status and handoff are kept per workspace and scope, so two of one workspace
   * would overwrite each other's. Throws `TaskOwnershipError` for a bench that is not of the
   * mission's workspace, and `TaskBenchPersonalError` for a Personal bench that the mission's
   * owner did not pair.
   */
  start(mission: NewMission): Promise<MissionTaskStart>;
  /**
   * The workspace's unended mission on the objective, else the one that ended last, else `null`,
   * whoever started it.
   */
  latestForObjective(props: {
    workspaceId: string;
    objectiveId: string;
  }): Promise<Task | null>;
}

const drizzleMissionTaskRepositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

export class DrizzleMissionTaskRepository implements MissionTaskRepository {
  private readonly database: Database;

  constructor(props: z.input<typeof drizzleMissionTaskRepositoryPropsSchema>) {
    this.database =
      drizzleMissionTaskRepositoryPropsSchema.parse(props).database;
  }

  async start(mission: NewMission): Promise<MissionTaskStart> {
    return this.database.inWorkspace(mission.task.workspaceId, (tx) =>
      this.startIn(tx, mission),
    );
  }

  async latestForObjective(props: {
    workspaceId: string;
    objectiveId: string;
  }): Promise<Task | null> {
    const [row] = await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .select()
        .from(taskTable)
        .where(
          and(
            eq(taskTable.workspaceId, props.workspaceId),
            eq(taskTable.missionObjectiveId, props.objectiveId),
          ),
        )
        .orderBy(
          desc(inArray(taskTable.state, openTaskStates)),
          sql`${taskTable.endedAt} desc nulls last`,
          desc(taskTable.queuedAt),
        )
        .limit(1),
    );
    return row === undefined ? null : TaskRows.task(row);
  }

  /** The insert runs under a savepoint, so the transaction can still read after it is refused. */
  private async startIn(
    transaction: Transaction,
    mission: NewMission,
  ): Promise<MissionTaskStart> {
    try {
      return await transaction.transaction((savepoint) =>
        this.insert(savepoint, mission),
      );
    } catch (error) {
      if (!openMissionViolationSchema.safeParse(error).success) {
        throw error;
      }
      const open = await this.open(transaction, mission.task);
      return open ?? this.startIn(transaction, mission);
    }
  }

  private async insert(
    transaction: Transaction,
    mission: NewMission,
  ): Promise<MissionTaskStart> {
    const { now } = mission;
    const { workspaceId, benchId, ownerUserId } = mission.task;
    if (benchId !== null) {
      await BenchAdmission.require({
        transaction,
        workspaceId,
        benchId,
        workOwnerId: ownerUserId,
      });
    }

    const thread = await ThreadInsertion.store({
      executor: transaction,
      thread: mission.thread,
      now,
    });

    const [task] = await transaction
      .insert(taskTable)
      .values(TaskRows.values({ ...mission.task, threadId: thread.id }))
      .returning();
    if (task === undefined) {
      throw new TaskStoreWriteError({ record: 'task' });
    }

    return { kind: 'started', thread, task: TaskRows.task(task) };
  }

  /**
   * The unended mission of the task's workspace on the objective, as the index that blocked the
   * insert counts them. `null` when it has ended since.
   */
  private async open(
    transaction: Transaction,
    task: NewMission['task'],
  ): Promise<MissionTaskStart | null> {
    const [row] = await transaction
      .select({ threadId: taskTable.threadId, taskId: taskTable.id })
      .from(taskTable)
      .where(
        and(
          eq(taskTable.workspaceId, task.workspaceId),
          eq(taskTable.missionObjectiveId, task.mission.objectiveId),
          inArray(taskTable.state, openTaskStates),
        ),
      );
    return row === undefined ? null : { kind: 'already_running', ...row };
  }
}
