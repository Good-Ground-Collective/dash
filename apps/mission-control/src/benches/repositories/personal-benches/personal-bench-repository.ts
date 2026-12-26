import { and, eq, inArray, ne } from 'drizzle-orm';
import { z } from 'zod';

import { serviceProfileTable } from '#src/auth/repositories/service-principals/service-principals-table.ts';
import type {
  Database,
  Transaction,
} from '#src/platform/services/database/database.ts';
import { unheldTaskStates } from '#src/tasks/definitions/task-states/task-states.ts';
import { taskTable } from '#src/tasks/repositories/tasks/tasks-table.ts';

export type PersonalBenchChange = 'saved' | 'others_work_waiting';

export interface PersonalBenchRepository {
  /**
   * Marks the bench account `principalId` Personal or Shared. Marking it Personal changes nothing
   * and answers `others_work_waiting` while a `queued` or `resumable` task on it is owned by
   * anyone but its pairer. The check and the write are one step, which no task can be stored
   * between. Marking it Shared always saves.
   */
  change(props: {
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
    principalId: string;
    personal: boolean;
  }): Promise<PersonalBenchChange> {
    const { principalId, personal } = props;
    return this.database.orm.transaction(async (transaction) => {
      const [bench] = await transaction
        .select({ pairerUserId: serviceProfileTable.ownerUserId })
        .from(serviceProfileTable)
        .where(eq(serviceProfileTable.principalId, principalId))
        .for('no key update');
      if (bench === undefined) {
        return 'saved';
      }
      if (
        personal &&
        (await this.othersWorkWaits(transaction, { principalId, ...bench }))
      ) {
        return 'others_work_waiting';
      }

      await transaction
        .update(serviceProfileTable)
        .set({ personal })
        .where(eq(serviceProfileTable.principalId, principalId));
      return 'saved';
    });
  }

  private async othersWorkWaits(
    transaction: Transaction,
    props: { principalId: string; pairerUserId: string },
  ): Promise<boolean> {
    const [waiting] = await transaction
      .select({ id: taskTable.id })
      .from(taskTable)
      .where(
        and(
          eq(taskTable.serviceProfileId, props.principalId),
          inArray(taskTable.state, unheldTaskStates),
          ne(taskTable.ownerUserId, props.pairerUserId),
        ),
      )
      .limit(1);
    return waiting !== undefined;
  }
}
