import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';

import type { Database } from '#src/platform/services/database/database.ts';
import type {
  NewResearchThread,
  NewTask,
  ResearchThread,
  Task,
} from '#src/tasks/contracts/task.ts';
import type { TaskMission } from '#src/tasks/contracts/task-mission.ts';
import { openTaskStates } from '#src/tasks/definitions/task-states/task-states.ts';
import { TaskOwnershipError, TaskStoreWriteError } from '#src/tasks/errors.ts';
import { BenchOwnership } from '#src/tasks/repositories/benches/bench-ownership.ts';
import { researchThreadTable } from '#src/tasks/repositories/research-threads/research-threads-table.ts';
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
   * owner's unended mission on the objective when there is one, in whichever workspace it is:
   * a mission's status and handoff are kept per person and scope, so two missions of one person
   * would overwrite each other's. Throws `TaskOwnershipError` for a bench that is not of the
   * mission's workspace.
   */
  start(mission: NewMission): Promise<MissionTaskStart>;
  /**
   * The workspace's unended mission on the objective, the reader's own first when there are
   * several, which is the one their stop reaches, else the one that ended last, else `null`.
   */
  latestForObjective(props: {
    workspaceId: string;
    readerUserId: string;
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
    await this.requireWorkspaceBench(mission.task);
    try {
      return await this.insert(mission);
    } catch (error) {
      if (!openMissionViolationSchema.safeParse(error).success) {
        throw error;
      }
      const open = await this.open(mission.task);
      return open ?? this.start(mission);
    }
  }

  async latestForObjective(props: {
    workspaceId: string;
    readerUserId: string;
    objectiveId: string;
  }): Promise<Task | null> {
    const [row] = await this.database.orm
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
        desc(
          sql`${inArray(taskTable.state, openTaskStates)} and ${eq(taskTable.ownerUserId, props.readerUserId)}`,
        ),
        sql`${taskTable.endedAt} desc nulls last`,
        desc(taskTable.queuedAt),
      )
      .limit(1);
    return row === undefined ? null : TaskRows.task(row);
  }

  private async requireWorkspaceBench(task: NewMission['task']): Promise<void> {
    const { workspaceId, benchId } = task;
    if (
      benchId !== null &&
      !(await BenchOwnership.owns({
        database: this.database,
        workspaceId,
        benchId,
      }))
    ) {
      throw new TaskOwnershipError({ subject: 'bench' });
    }
  }

  private async insert(mission: NewMission): Promise<MissionTaskStart> {
    const { now } = mission;
    return this.database.orm.transaction(async (transaction) => {
      const [thread] = await transaction
        .insert(researchThreadTable)
        .values({ ...mission.thread, createdAt: now, updatedAt: now })
        .returning();
      if (thread === undefined) {
        throw new TaskStoreWriteError({ record: 'research thread' });
      }

      const [task] = await transaction
        .insert(taskTable)
        .values(TaskRows.values({ ...mission.task, threadId: thread.id }))
        .returning();
      if (task === undefined) {
        throw new TaskStoreWriteError({ record: 'task' });
      }

      return { kind: 'started', thread, task: TaskRows.task(task) };
    });
  }

  /**
   * The person's unended mission on the objective in any workspace, as the index that blocked the
   * insert counts them. `null` when it has ended since.
   */
  private async open(
    task: NewMission['task'],
  ): Promise<MissionTaskStart | null> {
    const [row] = await this.database.orm
      .select({ threadId: taskTable.threadId, taskId: taskTable.id })
      .from(taskTable)
      .where(
        and(
          eq(taskTable.ownerUserId, task.ownerUserId),
          eq(taskTable.missionObjectiveId, task.mission.objectiveId),
          inArray(taskTable.state, openTaskStates),
        ),
      );
    return row === undefined ? null : { kind: 'already_running', ...row };
  }
}
