import type { RevocationWorld } from '#src/tasks/__tests__/support/revocation/revocation-world.ts';
import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import type { NewTask, Task } from '#src/tasks/contracts/task.ts';

/**
 * Three held runs of Ada's claimed from the last id to the first, so Postgres comes to their rows
 * in the reverse of id order unless it is asked to sort them.
 */
export class ReverseClaimedRuns {
  static async claimed(
    world: RevocationWorld,
    changes: Partial<NewTask> = {},
  ): Promise<[Task, Task, Task]> {
    const queue = (benchId: string) =>
      TaskQueueing.queue(world.store, { ...changes, benchId });
    const queued = [
      await queue(taskIds.deskBench),
      await queue(taskIds.deskBench),
      await queue(taskIds.spareBench),
    ].toSorted((one, other) => other.id.localeCompare(one.id));
    const claimed: Task[] = [];
    for (const task of queued) {
      claimed.unshift(await world.claimedAgain(task));
    }
    const [first, middle, last] = claimed;
    if (first === undefined || middle === undefined || last === undefined) {
      throw new TypeError('Three runs were not claimed');
    }
    return [first, middle, last];
  }
}
