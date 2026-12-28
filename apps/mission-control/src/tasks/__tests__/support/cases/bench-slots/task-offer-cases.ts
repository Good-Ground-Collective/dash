import { expect, it } from 'vitest';

import {
  taskIds,
  TaskFixtures,
} from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import type { TaskWorld } from '#src/tasks/__tests__/support/task-world.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

/** Which queued tasks the repository offers by the slots they weigh. */
export class TaskOfferCases {
  static define(world: () => TaskWorld): void {
    it('leaves out tasks heavier than the weight asked for, and counts none toward the limit', async () => {
      const heavy = await TaskQueueing.queue(world(), {
        slotWeight: 4,
        queuedAt: TaskFixtures.after(1),
      });
      const light = await TaskQueueing.queue(world(), {
        queuedAt: TaskFixtures.after(2),
      });

      const fitting = await world().tasks.offers(
        { workspaceId: foundingWorkspaceId, benchId: taskIds.deskBench },
        1,
        {
          maxSlotWeight: 3,
        },
      );
      const all = await world().tasks.offers(
        { workspaceId: foundingWorkspaceId, benchId: taskIds.deskBench },
        10,
      );

      expect(fitting.map((task) => task.id)).toEqual([light.id]);
      expect(all.map((task) => [task.id, task.slotWeight])).toEqual([
        [heavy.id, 4],
        [light.id, 1],
      ]);
    });
  }
}
