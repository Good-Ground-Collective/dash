import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { MissionFixtures } from '#src/tasks/__tests__/support/missions/mission-fixtures.ts';
import { TaskServicesWorld } from '#src/tasks/__tests__/support/services/task-services-world.ts';
import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import type { Task } from '#src/tasks/contracts/task.ts';
import { ThreadTaskAgentSuccession } from '#src/tasks/services/task-agent-succession/task-agent-succession.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const { ada, deskBench, spareBench } = taskIds;
const question = 'Which queue suits a long run?';

let services: TaskServicesWorld;
beforeEach(async () => {
  services = new TaskServicesWorld();
  await services.allowPersonalWork();
  services.startClock();
});
afterEach(() => {
  vi.useRealTimers();
});

/** What Ada's thread has been through. */
class AdaThread {
  static agent(): string {
    return services.agents.add({});
  }

  static async started(agentId?: string): Promise<Task> {
    const request = {
      userId: ada,
      workspaceId: foundingWorkspaceId,
      question,
      benchId: spareBench,
    };
    return (await services.queue.create({ ...request, agentId })).task;
  }

  static async cancelled(task: Task): Promise<Task> {
    services.clock.advance(1000);
    return services.queue.cancel({
      userId: ada,
      workspaceId: foundingWorkspaceId,
      taskId: task.id,
    });
  }

  static async followUp(
    previous: Task,
    props: { agentId?: string | null; benchId?: string } = {},
  ): Promise<Task> {
    services.clock.advance(1000);
    return services.queue.followUp({
      userId: ada,
      workspaceId: foundingWorkspaceId,
      threadId: previous.threadId,
      question,
      benchId: spareBench,
      ...props,
    });
  }

  /** An agent’s preparation chat, and the succession that reads it. */
  static async preparing() {
    const { objectiveId } = MissionFixtures.ASKED;
    const failed = await TaskQueueing.queue(services.world, {
      kind: 'chat',
      preparationObjectiveId: objectiveId,
      agentId: AdaThread.agent(),
    });
    const succession = new ThreadTaskAgentSuccession({
      tasks: services.world.tasks,
    });
    return { succession, failed, objectiveId };
  }

  /** Runs the task on the spare bench and ends it `outcome`. */
  static async ended(task: Task, outcome: 'done' | 'failed'): Promise<void> {
    services.capableBenches.allowAgents(spareBench);
    if (task.agentId !== null) {
      await services.world.claudeTokens.lend({ agentId: task.agentId });
    }
    const { payload } = await services.benchQueue.claim({
      workspaceId: foundingWorkspaceId,
      benchId: spareBench,
      taskId: task.id,
    });
    await services.benchQueue.finish({
      workspaceId: foundingWorkspaceId,
      benchId: spareBench,
      taskId: task.id,
      claimId: payload.claimId,
      outcome,
    });
  }
}

describe('ThreadTaskAgentSuccession for a follow-up', () => {
  it('keeps the agent of a thread whose latest task was cancelled or failed, with none done', async () => {
    const agentId = AdaThread.agent();
    const cancelled = await AdaThread.cancelled(
      await AdaThread.started(agentId),
    );
    const afterCancel = await AdaThread.followUp(cancelled);
    await AdaThread.ended(afterCancel, 'failed');

    const afterFailure = await AdaThread.followUp(afterCancel);

    expect(afterCancel).toMatchObject({ agentId, parentTaskId: null });
    expect(afterFailure).toMatchObject({ agentId, parentTaskId: null });
  });

  it('takes the agent of the latest task over that of the latest done one, which stays the parent', async () => {
    const done = await AdaThread.started(AdaThread.agent());
    await AdaThread.ended(done, 'done');
    const agentId = AdaThread.agent();
    await AdaThread.cancelled(await AdaThread.followUp(done, { agentId }));

    const next = await AdaThread.followUp(done);

    expect(next).toMatchObject({ agentId, parentTaskId: done.id });
  });

  it('runs as the owner when the latest task did, though an older one had an agent', async () => {
    const first = await AdaThread.started(AdaThread.agent());
    await AdaThread.cancelled(
      await AdaThread.followUp(first, { agentId: null }),
    );

    await expect(AdaThread.followUp(first)).resolves.toMatchObject({
      agentId: null,
    });
  });

  it('runs as the owner when asked with null, even over an archived agent', async () => {
    const agentId = AdaThread.agent();
    const first = await AdaThread.started(agentId);
    services.agents.archive(agentId);

    await expect(
      AdaThread.followUp(first, { agentId: null, benchId: deskBench }),
    ).resolves.toMatchObject({ agentId: null, benchId: deskBench });
  });
});

describe('ThreadTaskAgentSuccession for a retry', () => {
  it.each([
    { retry: 'keeping its agent', asked: undefined },
    { retry: 'naming another agent', asked: 'another-agent' },
  ])(
    'keeps the failed task’s objective on a retry $retry',
    async ({ asked }) => {
      const { succession, failed, objectiveId } = await AdaThread.preparing();

      expect(succession.forRetry({ failed, agentId: asked })).toMatchObject({
        preparationObjectiveId: objectiveId,
      });
    },
  );

  it('carries no objective on a retry with agentId null', async () => {
    const { succession, failed } = await AdaThread.preparing();

    expect(succession.forRetry({ failed, agentId: null })).not.toHaveProperty(
      'preparationObjectiveId',
    );
  });

  it('keeps the failed task’s agent when none is named, and takes the one that is', async () => {
    const agentId = AdaThread.agent();
    const failed = await AdaThread.cancelled(await AdaThread.started(agentId));
    const other = AdaThread.agent();
    const retry = {
      userId: ada,
      workspaceId: foundingWorkspaceId,
      taskId: failed.id,
    };

    await expect(services.queue.retry(retry)).resolves.toMatchObject({
      agentId,
    });
    await expect(
      services.queue.retry({ ...retry, agentId: other, benchId: spareBench }),
    ).resolves.toMatchObject({ agentId: other });
  });

  it("runs as the owner on the owner's default bench when asked with null", async () => {
    await services.world.settings.put({
      ownerUserId: ada,
      workspaceId: foundingWorkspaceId,
      defaultBenchId: deskBench,
    });
    const agentId = AdaThread.agent();
    const failed = await AdaThread.cancelled(await AdaThread.started(agentId));
    services.agents.archive(agentId);

    await expect(
      services.queue.retry({
        userId: ada,
        workspaceId: foundingWorkspaceId,
        taskId: failed.id,
        agentId: null,
      }),
    ).resolves.toMatchObject({ agentId: null, benchId: deskBench });
  });
});
