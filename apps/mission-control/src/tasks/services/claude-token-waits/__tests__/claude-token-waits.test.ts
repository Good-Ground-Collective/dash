import { describe, expect, it } from 'vitest';

import { TaskServicesWorld } from '#src/tasks/__tests__/support/services/task-services-world.ts';
import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const { ada, deskBench } = taskIds;

describe('SelectionClaudeTokenWaits', () => {
  it('holds back an agent task until its agent has a usable token', async () => {
    const services = new TaskServicesWorld();
    services.capableBenches.allowAgents(deskBench);
    const agentId = services.agents.add({
      ownerUserId: ada,
      benchIds: [deskBench],
      defaultBenchId: deskBench,
    });
    const { task } = await services.queue.create({
      ownerUserId: ada,
      workspaceId: foundingWorkspaceId,
      question: 'What broke?',
      agentId,
    });
    const own = await services.asked();
    const { waits } = services.world.claudeTokens;
    const offered = async () =>
      (await services.benchQueue.offers({ benchId: deskBench })).offers.map(
        (offer) => offer.taskId,
      );

    await expect(waits.among([task, own, null])).resolves.toEqual(
      new Set([task.id]),
    );
    await expect(offered()).resolves.toEqual([own.id]);
    await expect(
      services.benchQueue.claim({ benchId: deskBench, taskId: task.id }),
    ).rejects.toMatchObject({ name: 'TaskNotClaimableError' });

    await services.world.claudeTokens.lend({ agentId });

    await expect(waits.among([task, own])).resolves.toEqual(new Set());
    await expect(offered()).resolves.toEqual([task.id, own.id]);
  });
});
