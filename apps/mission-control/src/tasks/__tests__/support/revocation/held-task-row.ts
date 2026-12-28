import { eq } from 'drizzle-orm';

import { Gate } from '#src/tasks/__tests__/support/revocation/gate.ts';
import type { RevocationWorld } from '#src/tasks/__tests__/support/revocation/revocation-world.ts';
import type { Task } from '#src/tasks/contracts/task.ts';
import { taskTable } from '#src/tasks/repositories/tasks/tasks-table.ts';

/** A transaction of its own that holds one task's row, so others queue behind it. */
export class HeldTaskRow {
  /** Resolves once the row is held, answering what lets it go. */
  static async hold(
    world: RevocationWorld,
    task: Task,
  ): Promise<() => Promise<void>> {
    const gate = new Gate();
    const holding = world.store.database.system.transaction(
      async (transaction) => {
        await transaction
          .select({ id: taskTable.id })
          .from(taskTable)
          .where(eq(taskTable.id, task.id))
          .for('update');
        await gate.pass();
      },
    );
    await gate.reached;
    return async () => {
      gate.open();
      await holding;
    };
  }
}
