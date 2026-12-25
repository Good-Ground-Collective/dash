import { and, asc, eq, inArray, isNull, ne, sql } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import { z } from 'zod';

import type { Database } from '#src/platform/services/database/database.ts';
import type { Task } from '#src/tasks/contracts/task.ts';
import { taskLimits } from '#src/tasks/definitions/task-limits/task-limits.ts';
import { heldTaskStates } from '#src/tasks/definitions/task-states/task-states.ts';
import { taskBenchSettingsTable } from '#src/tasks/repositories/task-bench-settings/task-bench-settings-table.ts';
import { TaskRows } from '#src/tasks/repositories/tasks/task-rows.ts';
import { taskTable } from '#src/tasks/repositories/tasks/tasks-table.ts';

const drizzleTaskLimitRepositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

/**
 * The tasks that ran past what their bench's owner allows. A bench whose owner chose no limits is held to the defaults.
 */
export interface TaskLimitRepository {
  /** The held research tasks that started more than their bench's task time limit and one lease before `now`. */
  overTime(now: Date): Promise<Task[]>;
  /**
   * The `running` chats whose bench last reported progress for them more than the bench's silence
   * limit before `now`. A chat waiting on the owner is never listed, and neither is a mission.
   */
  silent(now: Date): Promise<Task[]>;
}

export class DrizzleTaskLimitRepository implements TaskLimitRepository {
  private readonly database: Database;

  constructor(props: z.input<typeof drizzleTaskLimitRepositoryPropsSchema>) {
    this.database = drizzleTaskLimitRepositoryPropsSchema.parse(props).database;
  }

  async overTime(now: Date): Promise<Task[]> {
    const limit = DrizzleTaskLimitRepository.limitInterval(
      taskBenchSettingsTable.taskTimeLimitMinutes,
      taskLimits.taskTimeLimitMs,
    );
    const rows = await this.database.orm
      .select({ task: taskTable })
      .from(taskTable)
      .leftJoin(
        taskBenchSettingsTable,
        DrizzleTaskLimitRepository.ownBenchSettingsJoin(),
      )
      .where(
        and(
          inArray(taskTable.state, heldTaskStates),
          ne(taskTable.kind, 'chat'),
          sql`${taskTable.startedAt} + ${limit} + ${taskLimits.leaseTtlMs} * interval '1 millisecond' < ${now.toISOString()}::timestamptz`,
        ),
      )
      .orderBy(asc(taskTable.startedAt));
    return rows.map((row) => TaskRows.task(row.task));
  }

  async silent(now: Date): Promise<Task[]> {
    const limit = DrizzleTaskLimitRepository.limitInterval(
      taskBenchSettingsTable.chatSilenceLimitMinutes,
      taskLimits.chatSilenceLimitMs,
    );
    const rows = await this.database.orm
      .select({ task: taskTable })
      .from(taskTable)
      .leftJoin(
        taskBenchSettingsTable,
        DrizzleTaskLimitRepository.ownBenchSettingsJoin(),
      )
      .where(
        and(
          eq(taskTable.state, 'running'),
          eq(taskTable.kind, 'chat'),
          isNull(taskTable.missionObjectiveId),
          sql`coalesce(${taskTable.lastProgressAt}, ${taskTable.startedAt}) + ${limit} < ${now.toISOString()}::timestamptz`,
        ),
      )
      .orderBy(asc(taskTable.lastProgressAt));
    return rows.map((row) => TaskRows.task(row.task));
  }

  private static ownBenchSettingsJoin() {
    return and(
      eq(taskBenchSettingsTable.ownerUserId, taskTable.ownerUserId),
      eq(taskBenchSettingsTable.benchId, taskTable.serviceProfileId),
    );
  }

  /** The bench's chosen limit as an interval, or the default when the bench has no row. */
  private static limitInterval(
    chosen: AnyPgColumn,
    defaultMilliseconds: number,
  ) {
    return sql`coalesce(${chosen}, ${defaultMilliseconds / 60_000}) * interval '1 minute'`;
  }
}
