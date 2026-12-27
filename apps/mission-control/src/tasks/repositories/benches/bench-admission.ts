import { and, eq } from 'drizzle-orm';

import { serviceProfileTable } from '#src/auth/repositories/service-principals/service-principals-table.ts';
import { PersonalBench } from '#src/benches/definitions/personal-bench/personal-bench.ts';
import type { Transaction } from '#src/platform/services/database/database.ts';
import {
  TaskBenchPersonalError,
  TaskOwnershipError,
} from '#src/tasks/errors.ts';
import { workspaceTable } from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

/** The last check before new work is stored for a bench, made in the transaction that stores it. */
export class BenchAdmission {
  /**
   * Throws `TaskOwnershipError` when the bench is not of the workspace, and
   * `TaskBenchPersonalError` when it is Personal and `workOwnerId` did not pair it. Holds the
   * bench's account row until the transaction ends, so it can't turn Personal before the work is
   * stored. The workspace's row is held first, because deleting a workspace takes it before its
   * benches.
   */
  static async require(props: {
    transaction: Transaction;
    workspaceId: string;
    benchId: string;
    workOwnerId: string;
  }): Promise<void> {
    const { transaction, workspaceId, benchId, workOwnerId } = props;
    await transaction
      .select({ id: workspaceTable.id })
      .from(workspaceTable)
      .where(eq(workspaceTable.id, workspaceId))
      .for('key share');

    const [bench] = await transaction
      .select({
        ownerUserId: serviceProfileTable.ownerUserId,
        personal: serviceProfileTable.personal,
      })
      .from(serviceProfileTable)
      .where(
        and(
          eq(serviceProfileTable.principalId, benchId),
          eq(serviceProfileTable.workspaceId, workspaceId),
        ),
      )
      .for('share');

    if (bench === undefined) {
      throw new TaskOwnershipError({ subject: 'bench' });
    }
    if (PersonalBench.refuses({ bench, workOwnerId })) {
      throw new TaskBenchPersonalError({ benchId });
    }
  }
}
