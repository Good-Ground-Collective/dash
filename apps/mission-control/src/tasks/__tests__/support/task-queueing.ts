import { expect } from 'vitest';

import type { NewTask, Task } from '#src/tasks/contracts/task.ts';
import {
  TaskFixtures,
  taskIds,
} from '#src/tasks/__tests__/support/task-fixtures.ts';
import type { TaskWorld } from '#src/tasks/__tests__/support/task-world.ts';

/** Sets up the queued and claimed tasks the cases work on. */
export class TaskQueueing {
  /** Queues a task for Ada's desk bench on a new thread of its own. */
  static async queue(
    world: TaskWorld,
    changes: Partial<NewTask> = {},
  ): Promise<Task> {
    const thread = await world.threads.insert({
      thread: TaskFixtures.thread(),
      now: changes.queuedAt ?? new Date(),
    });
    return world.tasks.insert(TaskFixtures.task(thread.id, changes));
  }

  /** Queues a task for the bench and has the bench claim it at `now`. */
  static async claimed(
    world: TaskWorld,
    props: { now: Date; benchId?: string; queuedAt?: Date },
  ): Promise<Task> {
    const benchId = props.benchId ?? taskIds.deskBench;
    const queued = await TaskQueueing.queue(world, {
      benchId,
      queuedAt: props.queuedAt ?? props.now,
    });
    const result = await world.tasks.claim({
      benchId,
      taskId: queued.id,
      now: props.now,
    });
    if (result.kind !== 'claimed') {
      throw new TypeError(`The claim came to ${result.kind}`);
    }
    expect(result.task.claimId).not.toBeNull();
    return result.task;
  }

  /** The claim id of a task a bench holds. */
  static claimIdOf(task: Task): string {
    if (task.claimId === null) {
      throw new TypeError('The task is not claimed.');
    }
    return task.claimId;
  }
}
