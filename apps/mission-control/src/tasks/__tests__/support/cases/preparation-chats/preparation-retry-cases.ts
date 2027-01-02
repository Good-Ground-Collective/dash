import { expect, it } from 'vitest';

import { MissionFixtures } from '#src/tasks/__tests__/support/missions/mission-fixtures.ts';
import type { TaskServicesWorld } from '#src/tasks/__tests__/support/services/task-services-world.ts';
import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import { PreparationChatAlreadyOpenError } from '#src/tasks/errors.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const preparation = {
  kind: 'chat',
  preparationObjectiveId: MissionFixtures.ASKED.objectiveId,
} as const;

const asAda = { userId: taskIds.ada, workspaceId: foundingWorkspaceId };

/** What retrying a preparation chat keeps. */
export class PreparationRetryCases {
  static define(services: () => TaskServicesWorld): void {
    PreparationRetryCases.keepsTheObjective(services);
    PreparationRetryCases.dropsItWithTheAgent(services);
  }

  /** An agent's preparation chat that was cancelled, and a way to retry it. */
  private static async cancelled(services: TaskServicesWorld) {
    const first = await TaskQueueing.queue(services.world, {
      ...preparation,
      agentId: services.agents.add({}),
    });
    await services.queue.cancel({ ...asAda, taskId: first.id });
    const retry = (changes: { agentId?: null } = {}) =>
      services.queue.retry({
        ...asAda,
        ...changes,
        taskId: first.id,
        benchId: taskIds.deskBench,
      });
    return { first, retry };
  }

  private static keepsTheObjective(services: () => TaskServicesWorld): void {
    it('still prepares the objective with its agent, and is refused while another chat does', async () => {
      const { first, retry } =
        await PreparationRetryCases.cancelled(services());

      await expect(retry()).resolves.toMatchObject({
        agentId: first.agentId,
        preparationObjectiveId: preparation.preparationObjectiveId,
      });
      await expect(retry()).rejects.toThrow(PreparationChatAlreadyOpenError);
    });
  }

  private static dropsItWithTheAgent(services: () => TaskServicesWorld): void {
    it('is an ordinary chat when retried with no agent', async () => {
      const { retry } = await PreparationRetryCases.cancelled(services());

      await expect(retry({ agentId: null })).resolves.toMatchObject({
        kind: 'chat',
        agentId: null,
        preparationObjectiveId: null,
      });
    });
  }
}
