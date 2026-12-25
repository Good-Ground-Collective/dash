import { TaskServicesWorld } from '#src/tasks/__tests__/support/services/task-services-world.ts';
import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const { ada, deskBench: benchId } = taskIds;

/** A claimed agent run of Ada's and the token it draws on. */
export class ClaimedAgentRun {
  static async claimed() {
    const services = new TaskServicesWorld();
    services.startClock();
    services.capableBenches.allowAgents(benchId);
    const agentId = services.agents.add({
      ownerUserId: ada,
      benchIds: [benchId],
      defaultBenchId: benchId,
    });
    const claudeTokens = services.world.claudeTokens;
    const claudeTokenId = await claudeTokens.lend({ agentId });
    const { task } = await services.queue.create({
      ownerUserId: ada,
      workspaceId: foundingWorkspaceId,
      question: 'What broke?',
      agentId,
    });
    const taskId = task.id;
    const { payload } = await services.benchQueue.claim({ benchId, taskId });
    const ids = { benchId, taskId, claimId: payload.claimId };
    return {
      services,
      claudeTokens,
      claudeTokenId,
      ids,
      token: () => claudeTokens.tokens.find({ id: claudeTokenId }),
      failed: (code: string) =>
        services.benchQueue.finish({
          ...ids,
          outcome: 'failed',
          failure: { code, message: 'Claude refused the token of this run' },
        }),
    };
  }
}
