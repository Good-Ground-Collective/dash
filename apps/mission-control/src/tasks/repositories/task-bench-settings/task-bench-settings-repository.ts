import { and, eq, sql } from 'drizzle-orm';
import { z } from 'zod';

import type { Database } from '#src/platform/services/database/database.ts';
import {
  type TaskBenchLimits,
  taskBenchLimitsSchema,
} from '#src/tasks/contracts/task.ts';
import { taskLimits } from '#src/tasks/definitions/task-limits/task-limits.ts';
import { TaskOwnershipError, TaskStoreWriteError } from '#src/tasks/errors.ts';
import { BenchOwnership } from '#src/tasks/repositories/benches/bench-ownership.ts';
import { taskBenchSettingsTable } from '#src/tasks/repositories/task-bench-settings/task-bench-settings-table.ts';

const drizzleTaskBenchSettingsRepositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

/** The limits a bench holds its tasks to when its owner chose none. */
export const defaultTaskBenchLimits: TaskBenchLimits = {
  taskTimeLimitMinutes: taskLimits.taskTimeLimitMs / 60_000,
  chatSilenceLimitMinutes: taskLimits.chatSilenceLimitMs / 60_000,
  chatIdleTimeoutMinutes: taskLimits.chatIdleTimeoutMs / 60_000,
};

export interface TaskBenchSettingsRepository {
  /** The limits of the owner's bench, or the defaults when the owner chose none. */
  get(ownerUserId: string, benchId: string): Promise<TaskBenchLimits>;
  /** The limits the owner chose, by bench id. A bench they never chose for has no entry. */
  list(ownerUserId: string): Promise<Map<string, TaskBenchLimits>>;
  /** Stores the bench's limits, replacing the choice before. Throws `TaskOwnershipError` and stores nothing when the bench is not the owner's. */
  put(
    ownerUserId: string,
    benchId: string,
    limits: TaskBenchLimits,
  ): Promise<TaskBenchLimits>;
}

export class DrizzleTaskBenchSettingsRepository implements TaskBenchSettingsRepository {
  private readonly database: Database;

  constructor(
    props: z.input<typeof drizzleTaskBenchSettingsRepositoryPropsSchema>,
  ) {
    this.database =
      drizzleTaskBenchSettingsRepositoryPropsSchema.parse(props).database;
  }

  async get(ownerUserId: string, benchId: string): Promise<TaskBenchLimits> {
    const [row] = await this.database.orm
      .select()
      .from(taskBenchSettingsTable)
      .where(
        and(
          eq(taskBenchSettingsTable.ownerUserId, ownerUserId),
          eq(taskBenchSettingsTable.benchId, benchId),
        ),
      );
    return row === undefined
      ? { ...defaultTaskBenchLimits }
      : taskBenchLimitsSchema.parse(row);
  }

  async list(ownerUserId: string): Promise<Map<string, TaskBenchLimits>> {
    const rows = await this.database.orm
      .select()
      .from(taskBenchSettingsTable)
      .where(eq(taskBenchSettingsTable.ownerUserId, ownerUserId));
    return new Map(
      rows.map((row) => [row.benchId, taskBenchLimitsSchema.parse(row)]),
    );
  }

  async put(
    ownerUserId: string,
    benchId: string,
    limits: TaskBenchLimits,
  ): Promise<TaskBenchLimits> {
    const chosen = taskBenchLimitsSchema.parse(limits);
    if (
      !(await BenchOwnership.owns({
        database: this.database,
        ownerUserId,
        benchId,
      }))
    ) {
      throw new TaskOwnershipError({ subject: 'bench' });
    }

    const [row] = await this.database.orm
      .insert(taskBenchSettingsTable)
      .values({ ownerUserId, benchId, ...chosen })
      .onConflictDoUpdate({
        target: [
          taskBenchSettingsTable.ownerUserId,
          taskBenchSettingsTable.benchId,
        ],
        set: { ...chosen, updatedAt: sql`now()` },
      })
      .returning();
    if (row === undefined) {
      throw new TaskStoreWriteError({ record: 'task bench settings' });
    }
    return taskBenchLimitsSchema.parse(row);
  }
}
