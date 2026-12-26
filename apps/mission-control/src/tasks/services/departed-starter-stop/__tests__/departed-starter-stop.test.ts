import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { InMemoryTaskWorld } from '#src/tasks/__tests__/support/in-memory-task-world.ts';
import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import type { Task } from '#src/tasks/contracts/task.ts';
import { StoredDepartedStarterStop } from '#src/tasks/services/departed-starter-stop/departed-starter-stop.ts';
import { DepartureStoppingTaskSweep } from '#src/tasks/services/task-sweep/departure-stopping-task-sweep.ts';

const oneFailingStopPropsSchema = z.object({
  tasks: z.array(z.custom<Task>()),
});

/** A stop over two queued tasks of a departed person, where cancelling the first always fails. */
class OneFailingStop {
  readonly announced: string[] = [];

  private readonly tasks: Task[];

  private constructor(props: z.input<typeof oneFailingStopPropsSchema>) {
    this.tasks = oneFailingStopPropsSchema.parse(props).tasks;
  }

  get second(): Task {
    return this.tasks[1]!;
  }

  stopping(): StoredDepartedStarterStop {
    const [first] = this.tasks;
    return new StoredDepartedStarterStop({
      departed: { listOpen: async () => this.tasks },
      tasks: {
        cancelQueued: async ({ taskId }: { taskId: string }) => {
          if (taskId === first!.id) {
            throw new TypeError('The task row is locked');
          }
          return this.tasks.find((task) => task.id === taskId) ?? null;
        },
        requestCancel: async () => null,
      },
      missions: { stopOpenMission: async () => null },
      announcements: {
        announce: async ({ task }: { task: Task }) => {
          this.announced.push(task.id);
        },
        announceThread: async () => {},
      },
    });
  }

  static async queued(): Promise<OneFailingStop> {
    const world = new InMemoryTaskWorld();
    const first = await TaskQueueing.queue(world);
    const second = await TaskQueueing.queue(world);
    return new OneFailingStop({
      tasks: [
        { ...first, ownerUserId: taskIds.ada },
        { ...second, ownerUserId: taskIds.ada },
      ],
    });
  }
}

describe('StoredDepartedStarterStop when one task can’t be stopped', () => {
  it('still ends the tasks after it', async () => {
    const world = await OneFailingStop.queued();

    await expect(world.stopping().stop({ now: new Date() })).resolves.toBe(1);

    expect(world.announced).toEqual([world.second.id]);
  });

  it('still lets the ordinary sweep run', async () => {
    const world = await OneFailingStop.queued();
    const sweep = new DepartureStoppingTaskSweep({
      departures: world.stopping(),
      sweep: { run: async () => 10 },
    });

    await expect(sweep.run({ now: new Date() })).resolves.toBe(11);
  });
});
