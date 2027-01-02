import { and, eq, sql } from 'drizzle-orm';
import { z } from 'zod';

import type { Database } from '#src/platform/services/database/database.ts';
import type { TaskSettings } from '#src/tasks/contracts/task-settings/task-settings.ts';
import { TaskOwnershipError, TaskStoreWriteError } from '#src/tasks/errors.ts';
import { BenchOwnership } from '#src/tasks/repositories/benches/bench-ownership.ts';
import { taskSettingsTable } from '#src/tasks/repositories/task-settings/task-settings-table.ts';

const drizzleTaskSettingsRepositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

export interface TaskSettingsRepository {
  /** What the person chose in the workspace, or `null` when they never chose there. */
  get(props: {
    ownerUserId: string;
    workspaceId: string;
  }): Promise<TaskSettings | null>;
  /** Stores the person's default bench in the workspace, or none, replacing their choice there. Throws `TaskOwnershipError` and stores nothing when the bench is not of the workspace. */
  put(props: {
    ownerUserId: string;
    workspaceId: string;
    defaultBenchId: string | null;
  }): Promise<TaskSettings>;
}

export class DrizzleTaskSettingsRepository implements TaskSettingsRepository {
  private readonly database: Database;

  constructor(props: z.input<typeof drizzleTaskSettingsRepositoryPropsSchema>) {
    this.database =
      drizzleTaskSettingsRepositoryPropsSchema.parse(props).database;
  }

  async get(props: {
    ownerUserId: string;
    workspaceId: string;
  }): Promise<TaskSettings | null> {
    const [row] = await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .select()
        .from(taskSettingsTable)
        .where(
          and(
            eq(taskSettingsTable.ownerUserId, props.ownerUserId),
            eq(taskSettingsTable.workspaceId, props.workspaceId),
          ),
        ),
    );
    return row ?? null;
  }

  async put(props: {
    ownerUserId: string;
    workspaceId: string;
    defaultBenchId: string | null;
  }): Promise<TaskSettings> {
    const { ownerUserId, workspaceId, defaultBenchId } = props;
    const [row] = await this.database.inWorkspace(workspaceId, async (tx) => {
      if (
        defaultBenchId !== null &&
        !(await BenchOwnership.owns({
          executor: tx,
          workspaceId,
          benchId: defaultBenchId,
        }))
      ) {
        throw new TaskOwnershipError({ subject: 'bench' });
      }

      return tx
        .insert(taskSettingsTable)
        .values({ ownerUserId, workspaceId, defaultBenchId })
        .onConflictDoUpdate({
          target: [
            taskSettingsTable.ownerUserId,
            taskSettingsTable.workspaceId,
          ],
          set: { defaultBenchId, updatedAt: sql`now()` },
        })
        .returning();
    });
    if (row === undefined) {
      throw new TaskStoreWriteError({ record: 'task settings' });
    }
    return row;
  }
}
