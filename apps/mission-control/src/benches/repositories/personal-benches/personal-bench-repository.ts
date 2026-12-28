import { and, eq, inArray, ne } from 'drizzle-orm';
import { z } from 'zod';

import { serviceProfileTable } from '#src/auth/repositories/service-principals/service-principals-table.ts';
import type {
  Database,
  Transaction,
} from '#src/platform/services/database/database.ts';
import { openTaskStates } from '#src/tasks/definitions/task-states/task-states.ts';
import { taskTable } from '#src/tasks/repositories/tasks/tasks-table.ts';

export type PersonalBenchChange = 'saved' | 'others_work_unfinished';

export interface PersonalBenchRepository {
  /**
   * Marks the bench account `principalId` Personal or Shared. Turning a Shared bench Personal
   * changes nothing and answers `others_work_unfinished` while a task on it that is owned by anyone
   * but its pairer is in any open state, running ones included. The check and the write are one
   * step, which no task can be stored between. Marking it Shared, or marking a Personal bench
   * Personal again, always saves.
   */
  change(props: {
    workspaceId: string;
    principalId: string;
    personal: boolean;
  }): Promise<PersonalBenchChange>;
}

const drizzlePersonalBenchRepositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

/** Holds the bench's account row while it looks, the row every task insert for the bench shares. */
export class DrizzlePersonalBenchRepository implements PersonalBenchRepository {
  private readonly database: Database;

  constructor(
    props: z.input<typeof drizzlePersonalBenchRepositoryPropsSchema>,
  ) {
    this.database =
      drizzlePersonalBenchRepositoryPropsSchema.parse(props).database;
  }

  async change(props: {
    workspaceId: string;
    principalId: string;
    personal: boolean;
  }): Promise<PersonalBenchChange> {
    const { principalId, personal } = props;
    return this.database.inWorkspace(props.workspaceId, async (tx) => {
      const [bench] = await tx
        .select({
          pairerUserId: serviceProfileTable.ownerUserId,
          personal: serviceProfileTable.personal,
        })
        .from(serviceProfileTable)
        .where(eq(serviceProfileTable.principalId, principalId))
        .for('no key update');
      if (bench === undefined) {
        return 'saved';
      }
      if (
        personal &&
        !bench.personal &&
        (await this.othersWorkUnfinished(tx, {
          principalId,
          pairerUserId: bench.pairerUserId,
        }))
      ) {
        return 'others_work_unfinished';
      }

      await tx
        .update(serviceProfileTable)
        .set({ personal })
        .where(eq(serviceProfileTable.principalId, principalId));
      return 'saved';
    });
  }

  private async othersWorkUnfinished(
    transaction: Transaction,
    props: { principalId: string; pairerUserId: string },
  ): Promise<boolean> {
    const [unfinished] = await transaction
      .select({ id: taskTable.id })
      .from(taskTable)
      .where(
        and(
          eq(taskTable.serviceProfileId, props.principalId),
          inArray(taskTable.state, openTaskStates),
          ne(taskTable.ownerUserId, props.pairerUserId),
        ),
      )
      .limit(1);
    return unfinished !== undefined;
  }
}
