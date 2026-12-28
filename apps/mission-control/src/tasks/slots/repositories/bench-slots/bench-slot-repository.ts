import { and, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';

import type {
  Database,
  Transaction,
} from '#src/platform/services/database/database.ts';
import type { BenchPlace } from '#src/tasks/contracts/task-operations.ts';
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
   * The slots chosen for the bench, or the default, and the summed weight of the tasks the bench
   * holds. Pass `transaction` to read inside it.
   */
  usage(bench: BenchPlace, transaction?: Transaction): Promise<BenchSlotUsage>;
}

export class DrizzleBenchSlotRepository implements BenchSlotRepository {
  private readonly database: Database;

  constructor(props: z.input<typeof drizzleBenchSlotRepositoryPropsSchema>) {
    this.database = drizzleBenchSlotRepositoryPropsSchema.parse(props).database;
  }

  async usage(
    bench: BenchPlace,
    transaction?: Transaction,
  ): Promise<BenchSlotUsage> {
    return transaction === undefined
      ? this.database.inWorkspace(bench.workspaceId, (tx) =>
          this.read(bench.benchId, tx),
        )
      : this.read(bench.benchId, transaction);
  }

  private async read(
    benchId: string,
    reader: Transaction,
  ): Promise<BenchSlotUsage> {
    const [chosen] = await reader
      .select({ maxSlots: taskBenchSettingsTable.maxSlots })
      .from(taskBenchSettingsTable)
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
