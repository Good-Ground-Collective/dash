import {
  and,
  asc,
  eq,
  inArray,
  isNotNull,
  isNull,
  type SQL,
  sql,
} from 'drizzle-orm';
import type { PgUpdateSetSource } from 'drizzle-orm/pg-core';
import { z } from 'zod';

import { serviceProfileTable } from '#src/auth/repositories/service-principals/service-principals-table.ts';
import type { Database } from '#src/platform/services/database/database.ts';
import type { Task } from '#src/tasks/contracts/task.ts';
import type { MissionRunControl } from '#src/tasks/contracts/task-mission.ts';
import {
  heldTaskStates,
  openTaskStates,
} from '#src/tasks/definitions/task-states/task-states.ts';
import { TaskRows } from '#src/tasks/repositories/tasks/task-rows.ts';
import { taskTable } from '#src/tasks/repositories/tasks/tasks-table.ts';

const drizzleMissionRunControlRepositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

/** A control just handed to a bench, with the mission as it then stands. */
export interface ServedMissionRunControl {
  control: MissionRunControl;
  task: Task;
}

/** An unended mission and the workspace of the bench it runs on, null when the bench was removed. */
export interface OpenMission {
  task: Task;
  workspaceId: string | null;
}

/**
 * The owner's pause, resume and stop on the mission's task row. Each write is one statement, so a
 * bench taking or releasing the mission meanwhile cannot leave it half applied. Every write leaves
 * an ended task as it is and returns `null`.
 */
export interface MissionRunControlRepository {
  /** The owner's unended mission on the objective, or `null` when there is none. */
  openForObjective(props: {
    ownerUserId: string;
    objectiveId: string;
  }): Promise<Task | null>;
  /** Everyone's unended missions, oldest first. */
  allOpen(): Promise<OpenMission[]>;
  /**
   * Pauses a mission no bench holds, and asks the bench of a held one to pause. Drops a resume not
   * yet told. Returns `null` for a mission asked to stop.
   */
  pause(props: { taskId: string; now: Date }): Promise<Task | null>;
  /**
   * Resumes a mission no bench holds, and asks the bench of a held, paused one to resume. Drops a
   * pause not yet told. Returns `null` for a mission asked to stop.
   */
  resume(props: { taskId: string; now: Date }): Promise<Task | null>;
  /**
   * Records that the owner asked the mission to stop, keeping the first time, and drops any pause
   * or resume not yet told.
   */
  requestStop(props: { taskId: string; now: Date }): Promise<Task | null>;
  /**
   * The control the bench holding `claimId` has not heard, marked as told, or `null` when none
   * waits. `stop` wins over the others. Telling `pause` marks the mission paused and telling
   * `resume` clears that.
   */
  take(props: {
    taskId: string;
    claimId: string;
    now: Date;
  }): Promise<ServedMissionRunControl | null>;
}

export class DrizzleMissionRunControlRepository implements MissionRunControlRepository {
  private readonly database: Database;

  constructor(
    props: z.input<typeof drizzleMissionRunControlRepositoryPropsSchema>,
  ) {
    this.database =
      drizzleMissionRunControlRepositoryPropsSchema.parse(props).database;
  }

  async openForObjective(props: {
    ownerUserId: string;
    objectiveId: string;
  }): Promise<Task | null> {
    const [row] = await this.database.orm
      .select()
      .from(taskTable)
      .where(
        and(
          eq(taskTable.ownerUserId, props.ownerUserId),
          eq(taskTable.missionObjectiveId, props.objectiveId),
          inArray(taskTable.state, openTaskStates),
        ),
      );
    return row === undefined ? null : TaskRows.task(row);
  }

  /** A task has no workspace of its own yet, so this is its bench's, which never changes and is the one the mission was asked for in. A `workspace_id` on the task would replace the join. */
  async allOpen(): Promise<OpenMission[]> {
    const rows = await this.database.orm
      .select({ task: taskTable, workspaceId: serviceProfileTable.workspaceId })
      .from(taskTable)
      .leftJoin(
        serviceProfileTable,
        eq(serviceProfileTable.principalId, taskTable.serviceProfileId),
      )
      .where(
        and(
          isNotNull(taskTable.missionObjectiveId),
          inArray(taskTable.state, openTaskStates),
        ),
      )
      .orderBy(asc(taskTable.queuedAt));
    return rows.map(({ task, workspaceId }) => ({
      task: TaskRows.task(task),
      workspaceId,
    }));
  }

  pause(props: { taskId: string; now: Date }): Promise<Task | null> {
    const held = DrizzleMissionRunControlRepository.isHeld();
    const now = DrizzleMissionRunControlRepository.at(props.now);
    return this.write(
      {
        pausedAt: sql`case when ${held} then ${taskTable.pausedAt} else coalesce(${taskTable.pausedAt}, ${now}) end`,
        pauseRequestedAt: sql`case when not ${held} then null when ${taskTable.pausedAt} is null then coalesce(${taskTable.pauseRequestedAt}, ${now}) else ${taskTable.pauseRequestedAt} end`,
        resumeRequestedAt: null,
      },
      and(eq(taskTable.id, props.taskId), isNull(taskTable.stopRequestedAt)),
    );
  }

  resume(props: { taskId: string; now: Date }): Promise<Task | null> {
    const held = DrizzleMissionRunControlRepository.isHeld();
    const now = DrizzleMissionRunControlRepository.at(props.now);
    return this.write(
      {
        pausedAt: sql`case when ${held} then ${taskTable.pausedAt} end`,
        pauseRequestedAt: null,
        resumeRequestedAt: sql`case when ${held} and ${taskTable.pausedAt} is not null then coalesce(${taskTable.resumeRequestedAt}, ${now}) end`,
      },
      and(eq(taskTable.id, props.taskId), isNull(taskTable.stopRequestedAt)),
    );
  }

  requestStop(props: { taskId: string; now: Date }): Promise<Task | null> {
    const now = DrizzleMissionRunControlRepository.at(props.now);
    return this.write(
      {
        stopRequestedAt: sql`coalesce(${taskTable.stopRequestedAt}, ${now})`,
        pauseRequestedAt: null,
        resumeRequestedAt: null,
      },
      eq(taskTable.id, props.taskId),
    );
  }

  async take(props: {
    taskId: string;
    claimId: string;
    now: Date;
  }): Promise<ServedMissionRunControl | null> {
    const claimed = and(
      eq(taskTable.id, props.taskId),
      eq(taskTable.claimId, props.claimId),
    );
    const running = and(claimed, isNull(taskTable.stopRequestedAt));

    const stop = await this.write(
      { stopServedAt: props.now },
      and(
        claimed,
        isNotNull(taskTable.stopRequestedAt),
        isNull(taskTable.stopServedAt),
      ),
    );
    if (stop !== null) {
      return { control: 'stop', task: stop };
    }

    const paused = await this.write(
      {
        pausedAt: sql`coalesce(${taskTable.pausedAt}, ${DrizzleMissionRunControlRepository.at(props.now)})`,
        pauseRequestedAt: null,
      },
      and(running, isNotNull(taskTable.pauseRequestedAt)),
    );
    if (paused !== null) {
      return { control: 'pause', task: paused };
    }

    const resumed = await this.write(
      { pausedAt: null, resumeRequestedAt: null },
      and(running, isNotNull(taskTable.resumeRequestedAt)),
    );
    return resumed === null ? null : { control: 'resume', task: resumed };
  }

  private async write(
    values: PgUpdateSetSource<typeof taskTable>,
    where: SQL | undefined,
  ): Promise<Task | null> {
    const [row] = await this.database.orm
      .update(taskTable)
      .set(values)
      .where(and(where, inArray(taskTable.state, openTaskStates)))
      .returning();
    return row === undefined ? null : TaskRows.task(row);
  }

  private static isHeld(): SQL {
    return sql`${inArray(taskTable.state, heldTaskStates)}`;
  }

  private static at(time: Date): SQL {
    return sql`${time.toISOString()}::timestamptz`;
  }
}
