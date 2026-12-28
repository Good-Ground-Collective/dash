import { expect } from 'vitest';

import type { NewTask, Task } from '#src/tasks/contracts/task.ts';
import type { TaskFinishProps } from '#src/tasks/contracts/task-operations.ts';
import {
  TaskFixtures,
  taskIds,
} from '#src/tasks/__tests__/support/task-fixtures.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import type { TaskWorld } from '#src/tasks/__tests__/support/task-world.ts';

/** Sets up the queued and claimed tasks the cases work on. */
export class TaskQueueing {
  /** Queues a task, by default Ada's for her desk bench, on a new thread of its owner's. */
  static async queue(
    world: TaskWorld,
    changes: Partial<NewTask> = {},
  ): Promise<Task> {
    const thread = await world.threads.insert({
      thread: TaskFixtures.thread({
        workspaceId: changes.workspaceId ?? foundingWorkspaceId,
        ownerUserId: changes.ownerUserId ?? taskIds.ada,
      }),
      now: changes.queuedAt ?? new Date(),
    });
    return world.tasks.insert(TaskFixtures.task(thread.id, changes));
  }

  /** Queues a task for the bench and has the bench claim it at `now`. */
  static async claimed(
    world: TaskWorld,
    props: {
      now: Date;
      benchId?: string;
      ownerUserId?: string;
      queuedAt?: Date;
      kind?: string;
    },
  ): Promise<Task> {
    const benchId = props.benchId ?? taskIds.deskBench;
    const queued = await TaskQueueing.queue(world, {
      kind: props.kind ?? 'research',
      benchId,
      ownerUserId: props.ownerUserId ?? taskIds.ada,
      queuedAt: props.queuedAt ?? props.now,
    });
    const result = await world.tasks.claim({
      workspaceId: foundingWorkspaceId,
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

  /** The bench takes the queued task and ends it `done`, with the answer document `artifact` when given. */
  static async finished(
    world: Pick<TaskWorld, 'tasks'>,
    props: {
      taskId: string;
      benchId: string;
      artifact?: { id: string; version: number };
    },
  ): Promise<void> {
    const now = new Date();
    const claimed = await world.tasks.claim({
      workspaceId: foundingWorkspaceId,
      benchId: props.benchId,
      taskId: props.taskId,
      now,
    });
    if (claimed.kind !== 'claimed') {
      throw new TypeError(`The claim came to ${claimed.kind}`);
    }
    const ended: TaskFinishProps = {
      workspaceId: foundingWorkspaceId,
      benchId: props.benchId,
      taskId: props.taskId,
      claimId: TaskQueueing.claimIdOf(claimed.task),
      outcome: 'done',
      answer: 'An answer.',
      now,
    };
    if (props.artifact !== undefined) {
      ended.artifact = props.artifact;
    }
    await world.tasks.finish(ended);
  }

  /** The claim id of a task a bench holds. */
  static claimIdOf(task: Task): string {
    if (task.claimId === null) {
      throw new TypeError('The task is not claimed.');
    }
    return task.claimId;
  }
}
