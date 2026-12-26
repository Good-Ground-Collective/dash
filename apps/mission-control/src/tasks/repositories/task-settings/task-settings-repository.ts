import { eq, sql } from 'drizzle-orm';
import { z } from 'zod';

import type { Database } from '#src/platform/services/database/database.ts';
import type { TaskSettings } from '#src/tasks/contracts/task.ts';
import { TaskOwnershipError, TaskStoreWriteError } from '#src/tasks/errors.ts';
import { BenchOwnership } from '#src/tasks/repositories/benches/bench-ownership.ts';
import { taskSettingsTable } from '#src/tasks/repositories/task-settings/task-settings-table.ts';

const drizzleTaskSettingsRepositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

export interface TaskSettingsRepository {
  /** The owner's settings, or `null` for an owner who never chose. */
  get(ownerUserId: string): Promise<TaskSettings | null>;
  /** Stores the owner's default bench, or none, replacing the choice before. Throws `TaskOwnershipError` and stores nothing when the bench is not the owner's. */
  put(
    ownerUserId: string,
    defaultBenchId: string | null,
  ): Promise<TaskSettings>;
}

export class DrizzleTaskSettingsRepository implements TaskSettingsRepository {
  private readonly database: Database;

  constructor(props: z.input<typeof drizzleTaskSettingsRepositoryPropsSchema>) {
    this.database =
      drizzleTaskSettingsRepositoryPropsSchema.parse(props).database;
  }

  async get(ownerUserId: string): Promise<TaskSettings | null> {
    const [row] = await this.database.orm
      .select()
      .from(taskSettingsTable)
      .where(eq(taskSettingsTable.ownerUserId, ownerUserId));
    return row ?? null;
  }

  async put(
    ownerUserId: string,
    defaultBenchId: string | null,
  ): Promise<TaskSettings> {
    if (
      defaultBenchId !== null &&
      !(await BenchOwnership.isPairedBy({
        database: this.database,
        ownerUserId,
        benchId: defaultBenchId,
      }))
    ) {
      throw new TaskOwnershipError({ subject: 'bench' });
    }

    const [row] = await this.database.orm
      .insert(taskSettingsTable)
      .values({ ownerUserId, defaultBenchId })
      .onConflictDoUpdate({
        target: taskSettingsTable.ownerUserId,
        set: { defaultBenchId, updatedAt: sql`now()` },
      })
      .returning();
    if (row === undefined) {
      throw new TaskStoreWriteError({ record: 'task settings' });
    }
    return row;
  }
}
