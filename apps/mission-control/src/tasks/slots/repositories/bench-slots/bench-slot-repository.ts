import { and, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';

import { serviceProfileTable } from '#src/auth/repositories/service-principals/service-principals-table.ts';
import type {
  Database,
  Transaction,
} from '#src/platform/services/database/database.ts';
import { taskLimits } from '#src/tasks/definitions/task-limits/task-limits.ts';
import { heldTaskStates } from '#src/tasks/definitions/task-states/task-states.ts';
import { taskBenchSettingsTable } from '#src/tasks/repositories/task-bench-settings/task-bench-settings-table.ts';
import { taskTable } from '#src/tasks/repositories/tasks/tasks-table.ts';

const drizzleBenchSlotRepositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

/** A bench's slots, and how many of them its held tasks take. */
export interface BenchSlotUsage {
  capacity: number;
  used: number;
}

export interface BenchSlotRepository {
  /**
   * The slots the bench's owner chose, or the default, and the summed weight of the tasks the bench
   * holds. Pass `transaction` to read inside it.
   */
  usage(benchId: string, transaction?: Transaction): Promise<BenchSlotUsage>;
}

export class DrizzleBenchSlotRepository implements BenchSlotRepository {
  private readonly database: Database;

  constructor(props: z.input<typeof drizzleBenchSlotRepositoryPropsSchema>) {
    this.database = drizzleBenchSlotRepositoryPropsSchema.parse(props).database;
  }

  async usage(
    benchId: string,
    transaction?: Transaction,
  ): Promise<BenchSlotUsage> {
    const reader = transaction ?? this.database.orm;
    const [chosen] = await reader
      .select({ maxSlots: taskBenchSettingsTable.maxSlots })
      .from(taskBenchSettingsTable)
      .innerJoin(
        serviceProfileTable,
        and(
          eq(serviceProfileTable.principalId, taskBenchSettingsTable.benchId),
          eq(
            serviceProfileTable.ownerUserId,
            taskBenchSettingsTable.ownerUserId,
          ),
        ),
      )
      .where(eq(taskBenchSettingsTable.benchId, benchId));
    const [held] = await reader
      .select({
        weight: sql`coalesce(sum(${taskTable.slotWeight}), 0)`.mapWith(Number),
      })
      .from(taskTable)
      .where(
        and(
          eq(taskTable.serviceProfileId, benchId),
          inArray(taskTable.state, heldTaskStates),
        ),
      );
    return {
      capacity: chosen?.maxSlots ?? taskLimits.maxRunningPerBench,
      used: held?.weight ?? 0,
    };
  }
}
