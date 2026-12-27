import { z } from 'zod';

import { HeldTaskRow } from '#src/tasks/__tests__/support/revocation/held-task-row.ts';
import type { RevocationWorld } from '#src/tasks/__tests__/support/revocation/revocation-world.ts';
import type { Task } from '#src/tasks/contracts/task.ts';

const postgresFailureSchema = z.object({
  cause: z.object({ code: z.string() }),
});

/**
 * Two calls that wait on the same held row at once. Over runs claimed last id first with the middle
 * one held, a second call that took the rows as it found them would hold the last id, which a first
 * one ordering by id comes to next, and Postgres would end one of the two as deadlocked.
 */
export class QueuedBehindRow {
  /**
   * Starts `first` while the task's row is held, then `second`, and lets the row go once both wait.
   * Answers `done` for each, or the Postgres code it failed with: `40P01` is a deadlock.
   */
  static async outcomes(
    world: RevocationWorld,
    task: Task,
    first: () => Promise<void>,
    second: () => Promise<void>,
  ): Promise<string[]> {
    const release = await HeldTaskRow.hold(world, task);
    const one = QueuedBehindRow.outcomeOf(first());
    await world.blocked(1);
    const other = QueuedBehindRow.outcomeOf(second());
    await world.blocked(2);
    await release();
    return Promise.all([one, other]);
  }

  private static async outcomeOf(call: Promise<void>): Promise<string> {
    try {
      await call;
      return 'done';
    } catch (error) {
      return postgresFailureSchema.parse(error).cause.code;
    }
  }
}
