import { describe, expect, it } from 'vitest';

import type { TaskServicesWorld } from '#src/tasks/__tests__/support/services/task-services-world.ts';
import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TaskNotClaimableError } from '#src/tasks/errors.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const bench = taskIds.deskBench;

/** What a bench is offered of agent work and personal work, by what its daemon says it runs. */
export class BenchWorkOfferCases {
  static define(services: () => TaskServicesWorld): void {
    BenchWorkOfferCases.agentTasks(services);
    BenchWorkOfferCases.personalTasks(services);
  }

  private static agentTasks(services: () => TaskServicesWorld): void {
    describe('LeasedBenchTaskQueue agent tasks', () => {
      it('offers and hands an agent task only to a bench that runs agents', async () => {
        const { agents, world, queue, benchQueue, capableBenches } = services();
        const agentId = agents.add({});
        await world.claudeTokens.lend({ agentId });
        const { task } = await queue.create({
          userId: taskIds.ada,
          workspaceId: foundingWorkspaceId,
          question: 'As the researcher?',
          benchId: bench,
          agentId,
        });

        const before = await benchQueue.offers({
          workspaceId: foundingWorkspaceId,
          benchId: bench,
        });
        await expect(
          benchQueue.claim({
            workspaceId: foundingWorkspaceId,
            benchId: bench,
            taskId: task.id,
          }),
        ).rejects.toThrow(TaskNotClaimableError);
        capableBenches.allowAgents(bench);
        const after = await benchQueue.offers({
          workspaceId: foundingWorkspaceId,
          benchId: bench,
        });

        expect(before.offers).toEqual([]);
        expect(await services().stored(task.id)).toMatchObject({
          state: 'queued',
        });
        expect(after.offers.map((offer) => offer.taskId)).toEqual([task.id]);
      });
    });
  }

  private static personalTasks(services: () => TaskServicesWorld): void {
    describe('LeasedBenchTaskQueue personal tasks', () => {
      it('offers and hands a task with no agent only to a bench that runs personal work', async () => {
        const { benchQueue, capableBenches } = services();
        const queued = await services().asked();
        capableBenches.revokePersonal(bench);

        const before = await benchQueue.offers({
          workspaceId: foundingWorkspaceId,
          benchId: bench,
        });
        await expect(
          benchQueue.claim({
            workspaceId: foundingWorkspaceId,
            benchId: bench,
            taskId: queued.id,
          }),
        ).rejects.toThrow(TaskNotClaimableError);
        capableBenches.allowPersonal(bench);
        const after = await benchQueue.offers({
          workspaceId: foundingWorkspaceId,
          benchId: bench,
        });

        expect(before.offers).toEqual([]);
        expect(await services().stored(queued.id)).toMatchObject({
          state: 'queued',
        });
        expect(after.offers.map((offer) => offer.taskId)).toEqual([queued.id]);
      });
    });
  }
}
