import {
  and,
  asc,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  type SQL,
  sql,
} from 'drizzle-orm';
import type { PgUpdateSetSource } from 'drizzle-orm/pg-core';
import { z } from 'zod';

import type {
  Database,
  DatabaseExecutor,
} from '#src/platform/services/database/database.ts';
import type { Task } from '#src/tasks/contracts/task.ts';
import type { MissionRunControl } from '#src/tasks/contracts/task-mission.ts';
import {
  heldTaskStates,
  openTaskStates,
} from '#src/tasks/definitions/task-states/task-states.ts';
import { TaskRows } from '#src/tasks/repositories/tasks/task-rows.ts';
import { RevocationWrites } from '#src/tasks/repositories/run-endings/revocation-writes.ts';
import { taskTable } from '#src/tasks/repositories/tasks/tasks-table.ts';

const drizzleMissionRunControlRepositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

/** A control just handed to a bench, with the mission as it then stands. */
export interface ServedMissionRunControl {
  control: MissionRunControl;
  task: Task;
}

/** The mission task a control is written to. */
export interface MissionControlProps {
  workspaceId: string;
  taskId: string;
  now: Date;
  /** As `TaskCancelProps.revoked`, for a stop. */
  revoked?: boolean;
}

/**
 * Pause, resume and stop on the mission's task row. Each write is one statement, so a
 * bench taking or releasing the mission meanwhile cannot leave it half applied. Every write leaves
 * an ended task as it is and returns `null`.
 */
export interface MissionRunControlRepository {
  /** The workspace's unended mission on the objective, whoever started it, or `null`. */
  openForObjective(props: {
    workspaceId: string;
    objectiveId: string;
  }): Promise<Task | null>;
  /**
   * The person's own unended mission on the objective in whichever workspace, the last queued when
   * several hold one, or `null`.
   */
  openStartedByForObjective(props: {
    ownerUserId: string;
    objectiveId: string;
  }): Promise<Task | null>;
  /** Everyone's unended missions, oldest first. */
  allOpen(): Promise<Task[]>;
  /**
   * Pauses a mission no bench holds, and asks the bench of a held one to pause. Drops a resume not
   * yet told. Returns `null` for a mission asked to stop.
   */
  pause(props: MissionControlProps): Promise<Task | null>;
  /**
   * Resumes a mission no bench holds, and asks the bench of a held, paused one to resume. Drops a
   * pause not yet told. Returns `null` for a mission asked to stop.
   */
  resume(props: MissionControlProps): Promise<Task | null>;
  /**
   * Records that the mission was asked to stop, keeping the first time, and drops any pause
   * or resume not yet told.
   */
  requestStop(props: MissionControlProps): Promise<Task | null>;
  /**
   * The control the bench holding `claimId` has not heard, marked as told, or `null` when none
   * waits. `stop` wins over the others. Telling `pause` marks the mission paused and telling
   * `resume` clears that.
   */
  take(props: {
    workspaceId: string;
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
            inArray(taskTable.state, openTaskStates),
          ),
        ),
    );
    return row === undefined ? null : TaskRows.task(row);
  }

  async openStartedByForObjective(props: {
    ownerUserId: string;
    objectiveId: string;
  }): Promise<Task | null> {
    const [row] = await this.database.system
      .select()
      .from(taskTable)
      .where(
        and(
          eq(taskTable.ownerUserId, props.ownerUserId),
          eq(taskTable.missionObjectiveId, props.objectiveId),
          inArray(taskTable.state, openTaskStates),
        ),
      )
      .orderBy(desc(taskTable.queuedAt), asc(taskTable.id))
      .limit(1);
    return row === undefined ? null : TaskRows.task(row);
  }

  async allOpen(): Promise<Task[]> {
    const rows = await this.database.system
      .select()
      .from(taskTable)
      .where(
        and(
          isNotNull(taskTable.missionObjectiveId),
          inArray(taskTable.state, openTaskStates),
        ),
      )
      .orderBy(asc(taskTable.queuedAt));
    return rows.map((row) => TaskRows.task(row));
  }

  pause(props: MissionControlProps): Promise<Task | null> {
    const held = DrizzleMissionRunControlRepository.isHeld();
    const now = DrizzleMissionRunControlRepository.at(props.now);
    return this.database.inWorkspace(props.workspaceId, (tx) =>
      this.write(
        tx,
        {
          pausedAt: sql`case when ${held} then ${taskTable.pausedAt} else coalesce(${taskTable.pausedAt}, ${now}) end`,
          pauseRequestedAt: sql`case when not ${held} then null when ${taskTable.pausedAt} is null then coalesce(${taskTable.pauseRequestedAt}, ${now}) else ${taskTable.pauseRequestedAt} end`,
          resumeRequestedAt: null,
        },
        and(
          DrizzleMissionRunControlRepository.inWorkspace(props),
          isNull(taskTable.stopRequestedAt),
        ),
      ),
    );
  }

  resume(props: MissionControlProps): Promise<Task | null> {
    const held = DrizzleMissionRunControlRepository.isHeld();
    const now = DrizzleMissionRunControlRepository.at(props.now);
    return this.database.inWorkspace(props.workspaceId, (tx) =>
      this.write(
        tx,
        {
          pausedAt: sql`case when ${held} then ${taskTable.pausedAt} end`,
          pauseRequestedAt: null,
          resumeRequestedAt: sql`case when ${held} and ${taskTable.pausedAt} is not null then coalesce(${taskTable.resumeRequestedAt}, ${now}) end`,
        },
        and(
          DrizzleMissionRunControlRepository.inWorkspace(props),
          isNull(taskTable.stopRequestedAt),
        ),
      ),
    );
  }

  requestStop(props: MissionControlProps): Promise<Task | null> {
    const now = DrizzleMissionRunControlRepository.at(props.now);
    return this.database.inWorkspace(props.workspaceId, (tx) =>
      this.write(
        tx,
        {
          stopRequestedAt: sql`coalesce(${taskTable.stopRequestedAt}, ${now})`,
          pauseRequestedAt: null,
          resumeRequestedAt: null,
          ...RevocationWrites.asked(props),
        },
        DrizzleMissionRunControlRepository.inWorkspace(props),
      ),
    );
  }

  async take(props: {
    workspaceId: string;
    taskId: string;
    claimId: string;
    now: Date;
  }): Promise<ServedMissionRunControl | null> {
    const claimed = and(
      eq(taskTable.id, props.taskId),
      eq(taskTable.claimId, props.claimId),
    );
    const running = and(claimed, isNull(taskTable.stopRequestedAt));

    return this.database.inWorkspace(props.workspaceId, async (tx) => {
      const stop = await this.write(
        tx,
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
        tx,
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
        tx,
        { pausedAt: null, resumeRequestedAt: null },
        and(running, isNotNull(taskTable.resumeRequestedAt)),
      );
      return resumed === null ? null : { control: 'resume', task: resumed };
    });
  }

  private async write(
    executor: DatabaseExecutor,
    values: PgUpdateSetSource<typeof taskTable>,
    where: SQL | undefined,
  ): Promise<Task | null> {
    const [row] = await executor
      .update(taskTable)
      .set(values)
      .where(and(where, inArray(taskTable.state, openTaskStates)))
      .returning();
    return row === undefined ? null : TaskRows.task(row);
  }

  private static inWorkspace(props: MissionControlProps): SQL | undefined {
    return and(
      eq(taskTable.id, props.taskId),
      eq(taskTable.workspaceId, props.workspaceId),
    );
  }

  private static isHeld(): SQL {
    return sql`${inArray(taskTable.state, heldTaskStates)}`;
  }

  private static at(time: Date): SQL {
    return sql`${time.toISOString()}::timestamptz`;
  }
}
