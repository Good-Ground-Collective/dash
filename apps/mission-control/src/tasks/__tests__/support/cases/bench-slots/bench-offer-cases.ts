import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { describe, expect, it } from 'vitest';

import type { TaskServicesWorld } from '#src/tasks/__tests__/support/services/task-services-world.ts';
import {
  TaskFixtures,
  taskIds,
} from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import { defaultTaskBenchLimits } from '#src/tasks/definitions/task-limits/default-task-bench-limits.ts';

/** What a bench is offered when its tasks weigh more than one slot each. */
export class BenchOfferCases {
  static define(services: () => TaskServicesWorld): void {
    describe('LeasedBenchTaskQueue offers by weight', () => {
      it('offers only what fits the free slots together, and names the capacity', async () => {
        const { world, benchQueue } = services();
        const bench = taskIds.deskBench;
        await world.benchSettings.put({
          updatedBy: taskIds.ada,
          workspaceId: foundingWorkspaceId,
          benchId: bench,
          settings: {
            ...defaultTaskBenchLimits,
            maxSlots: 4,
          },
        });
        const weighing = (slotWeight: number, seconds: number) =>
          TaskQueueing.queue(world, {
            slotWeight,
            queuedAt: TaskFixtures.after(seconds),
          });
        await weighing(5, 1);
        const heavy = await weighing(3, 2);
        await weighing(2, 3);
        const light = await weighing(1, 4);

        const before = await benchQueue.offers({
          workspaceId: foundingWorkspaceId,
          benchId: bench,
        });
        await benchQueue.claim({
          workspaceId: foundingWorkspaceId,
          benchId: bench,
          taskId: heavy.id,
        });
        const after = await benchQueue.offers({
          workspaceId: foundingWorkspaceId,
          benchId: bench,
        });

        expect(before.capacity).toBe(4);
        expect(before.offers.map((offer) => offer.taskId)).toEqual([
          heavy.id,
          light.id,
        ]);
        expect(after.offers.map((offer) => offer.taskId)).toEqual([light.id]);
      });
    });
  }
}
