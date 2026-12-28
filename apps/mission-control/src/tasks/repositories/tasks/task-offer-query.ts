import { and, asc, eq, lte } from 'drizzle-orm';
import { z } from 'zod';

import type { Database } from '#src/platform/services/database/database.ts';
import type { Task } from '#src/tasks/contracts/task.ts';
import type {
  BenchPlace,
  TaskOfferOptions,
} from '#src/tasks/contracts/task-operations.ts';
import { PausedMissionExclusion } from '#src/tasks/repositories/tasks/paused-mission-exclusion.ts';
import { TaskRows } from '#src/tasks/repositories/tasks/task-rows.ts';
import { taskTable } from '#src/tasks/repositories/tasks/tasks-table.ts';
import { UnrunnableTaskExclusions } from '#src/tasks/repositories/tasks/unrunnable-task-exclusions.ts';

const drizzleTaskOfferQueryPropsSchema = z.object({
  database: z.custom<Database>(),
});

export interface TaskOfferQuery {
  /**
   * The bench's `queued` tasks that `options` allow, oldest `queuedAt` first, at most `limit`. A
   * paused task is left out unless an owner message waits.
   */
  offers(
    bench: BenchPlace,
    limit: number,
    options?: TaskOfferOptions,
  ): Promise<Task[]>;
}

export class DrizzleTaskOfferQuery implements TaskOfferQuery {
  private readonly database: Database;

  constructor(props: z.input<typeof drizzleTaskOfferQueryPropsSchema>) {
    this.database = drizzleTaskOfferQueryPropsSchema.parse(props).database;
  }

  async offers(
    bench: BenchPlace,
    limit: number,
    options: TaskOfferOptions = {},
  ): Promise<Task[]> {
    const rows = await this.database.inWorkspace(bench.workspaceId, (tx) =>
      tx
        .select()
        .from(taskTable)
        .where(
          and(
            eq(taskTable.serviceProfileId, bench.benchId),
            eq(taskTable.state, 'queued'),
            options.maxSlotWeight === undefined
              ? undefined
              : lte(taskTable.slotWeight, options.maxSlotWeight),
            ...UnrunnableTaskExclusions.of(options),
            PausedMissionExclusion.of(),
          ),
        )
        .orderBy(asc(taskTable.queuedAt))
        .limit(limit),
    );
    return rows.map((row) => TaskRows.task(row));
  }
}
