import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import {
  TaskFixtures,
  taskIds,
} from '#src/tasks/__tests__/support/task-fixtures.ts';
import type { TaskWorld } from '#src/tasks/__tests__/support/task-world.ts';
import type { Task } from '#src/tasks/contracts/task.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

/** A mission queued to Ada's desk bench, and that bench taking it. */
export class MissionRunFixtures {
  static at(seconds: number): Date {
    return TaskFixtures.after(seconds);
  }

  static queued(world: TaskWorld): Promise<Task> {
    return TaskQueueing.queue(world, {
      kind: 'chat',
      queuedAt: MissionRunFixtures.at(0),
      mission: {
        objectiveId: 'I_epic',
        scopeKind: 'epic',
        scopeId: '12',
        settings: {
          trustedLogins: ['octocat'],
          baseBranch: 'main',
          ticketsInFlight: 1,
          sandbox: 'container',
        },
      },
    });
  }

  static async claim(world: TaskWorld, task: Task): Promise<string> {
    const claimed = await world.tasks.claim({
      workspaceId: foundingWorkspaceId,
      benchId: taskIds.deskBench,
      taskId: task.id,
      now: MissionRunFixtures.at(1),
    });
    if (claimed.kind !== 'claimed') {
      throw new TypeError(`The claim came to ${claimed.kind}, not claimed.`);
    }
    return TaskQueueing.claimIdOf(claimed.task);
  }
}
