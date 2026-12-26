import { eq, sql } from 'drizzle-orm';
import { z } from 'zod';

import { serviceProfileTable } from '#src/auth/repositories/service-principals/service-principals-table.ts';
import type { Database } from '#src/platform/services/database/database.ts';
import {
  type TaskBenchLimits,
  taskBenchLimitsSchema,
  type TaskBenchSettings,
  type TaskBenchSettingsChange,
  taskBenchSettingsChangeSchema,
  taskBenchSettingsSchema,
} from '#src/tasks/contracts/task.ts';
import { defaultTaskBenchLimits } from '#src/tasks/definitions/task-limits/default-task-bench-limits.ts';
import { TaskOwnershipError, TaskStoreWriteError } from '#src/tasks/errors.ts';
import { BenchOwnership } from '#src/tasks/repositories/benches/bench-ownership.ts';
import { taskBenchSettingsTable } from '#src/tasks/repositories/task-bench-settings/task-bench-settings-table.ts';

const drizzleTaskBenchSettingsRepositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

export interface TaskBenchSettingsRepository {
  /** The limits of the bench, or the defaults when none were chosen. */
  get(benchId: string): Promise<TaskBenchLimits>;
  /** What was chosen for the workspace's benches, by bench id. A bench nothing was chosen for has no entry. */
  list(props: { workspaceId: string }): Promise<Map<string, TaskBenchSettings>>;
  /**
   * Stores the bench's settings, replacing the choice before, and who chose them. Slots left out are
   * kept. Throws `TaskOwnershipError` and stores nothing when the bench is not of the workspace.
   */
  put(props: {
    updatedBy: string;
    workspaceId: string;
    benchId: string;
    settings: TaskBenchSettingsChange;
  }): Promise<TaskBenchSettings>;
}

export class DrizzleTaskBenchSettingsRepository implements TaskBenchSettingsRepository {
  private readonly database: Database;

  constructor(
    props: z.input<typeof drizzleTaskBenchSettingsRepositoryPropsSchema>,
  ) {
    this.database =
      drizzleTaskBenchSettingsRepositoryPropsSchema.parse(props).database;
  }

  async get(benchId: string): Promise<TaskBenchLimits> {
    const [row] = await this.database.orm
      .select()
      .from(taskBenchSettingsTable)
      .where(eq(taskBenchSettingsTable.benchId, benchId));
    return row === undefined
      ? { ...defaultTaskBenchLimits }
      : taskBenchLimitsSchema.parse(row);
  }

  async list(props: {
    workspaceId: string;
  }): Promise<Map<string, TaskBenchSettings>> {
    const rows = await this.database.orm
      .select({ chosen: taskBenchSettingsTable })
      .from(taskBenchSettingsTable)
      .innerJoin(
        serviceProfileTable,
        eq(serviceProfileTable.principalId, taskBenchSettingsTable.benchId),
      )
      .where(eq(serviceProfileTable.workspaceId, props.workspaceId));
    return new Map(
      rows.map(({ chosen }) => [
        chosen.benchId,
        taskBenchSettingsSchema.parse(chosen),
      ]),
    );
  }

  async put(props: {
    updatedBy: string;
    workspaceId: string;
    benchId: string;
    settings: TaskBenchSettingsChange;
  }): Promise<TaskBenchSettings> {
    const { updatedBy, workspaceId, benchId } = props;
    const chosen = taskBenchSettingsChangeSchema.parse(props.settings);
    if (
      !(await BenchOwnership.owns({
        database: this.database,
        workspaceId,
        benchId,
      }))
    ) {
      throw new TaskOwnershipError({ subject: 'bench' });
    }

    const [row] = await this.database.orm
      .insert(taskBenchSettingsTable)
      .values({ benchId, updatedBy, ...chosen })
      .onConflictDoUpdate({
        target: taskBenchSettingsTable.benchId,
        set: { ...chosen, updatedBy, updatedAt: sql`now()` },
      })
      .returning();
    if (row === undefined) {
      throw new TaskStoreWriteError({ record: 'task bench settings' });
    }
    return taskBenchSettingsSchema.parse(row);
  }
}
