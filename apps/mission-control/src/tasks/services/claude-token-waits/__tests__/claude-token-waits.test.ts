import { describe, expect, it } from 'vitest';

import { TaskServicesWorld } from '#src/tasks/__tests__/support/services/task-services-world.ts';
import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const { ada, grace, deskBench } = taskIds;

describe('SelectionClaudeTokenWaits', () => {
  it('holds back an agent task until its agent has a usable token', async () => {
    const services = new TaskServicesWorld();
    services.capableBenches.allowAgents(deskBench);
    const agentId = services.agents.add({
      benchIds: [deskBench],
      defaultBenchId: deskBench,
    });
    const { task } = await services.queue.create({
      userId: ada,
      workspaceId: foundingWorkspaceId,
      question: 'What broke?',
      agentId,
    });
    await services.allowPersonalWork();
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

  it('answers for each task by the tokens of the person who started it', async () => {
    const services = new TaskServicesWorld();
    services.capableBenches.allowAgents(deskBench);
    const agentId = services.agents.add({
      benchIds: [deskBench],
      defaultBenchId: deskBench,
    });
    const { task } = await services.queue.create({
      userId: ada,
      workspaceId: foundingWorkspaceId,
      question: 'What broke?',
      agentId,
    });
    const colleagues = { ...task, id: 'colleagues', ownerUserId: grace };
    const { claudeTokens } = services.world;
    await claudeTokens.lend({ agentId });

    await expect(claudeTokens.waits.among([task, colleagues])).resolves.toEqual(
      new Set(['colleagues']),
    );

    await claudeTokens.lend({ agentId, ownerUserId: grace });

    await expect(claudeTokens.waits.among([task, colleagues])).resolves.toEqual(
      new Set(),
    );
  });
});

describe('SelectionClaudeTokenWaits for a task with no agent', () => {
  it('holds back the task, offers and view until its starter has a token of their own', async () => {
    const services = new TaskServicesWorld();
    services.capableBenches.allowPersonal(deskBench);
    const task = await services.asked();
    const { claudeTokens } = services.world;
    const offered = async () =>
      (await services.benchQueue.offers({ benchId: deskBench })).offers.map(
        (offer) => offer.taskId,
      );

    await claudeTokens.hold({ ownerUserId: grace });

    await expect(claudeTokens.waits.among([task])).resolves.toEqual(
      new Set([task.id]),
    );
    await expect(offered()).resolves.toEqual([]);
    await expect(
      services.benchQueue.claim({ benchId: deskBench, taskId: task.id }),
    ).rejects.toMatchObject({ name: 'TaskNotClaimableError' });

    await claudeTokens.hold();

    await expect(claudeTokens.waits.among([task])).resolves.toEqual(new Set());
    await expect(offered()).resolves.toEqual([task.id]);
  });

  it('answers for each task by the own tokens of the person who started it', async () => {
    const services = new TaskServicesWorld();
    const task = await services.asked();
    const colleagues = { ...task, id: 'colleagues', ownerUserId: grace };
    const { claudeTokens } = services.world;

    await claudeTokens.hold();

    await expect(claudeTokens.waits.among([task, colleagues])).resolves.toEqual(
      new Set(['colleagues']),
    );
  });
});

describe('SelectionClaudeTokenWaits for a starter who left', () => {
  it('holds back their task, though they lent the agent', async () => {
    const services = new TaskServicesWorld();
    services.capableBenches.allowAgents(deskBench);
    const agentId = services.agents.add({
      benchIds: [deskBench],
      defaultBenchId: deskBench,
    });
    const { task } = await services.queue.create({
      userId: ada,
      workspaceId: foundingWorkspaceId,
      question: 'What broke?',
      agentId,
    });
    const { claudeTokens } = services.world;
    await claudeTokens.lend({ agentId });

    await expect(claudeTokens.waits.among([task])).resolves.toEqual(new Set());
    await services.world.leaveWorkspace(ada);

    await expect(claudeTokens.waits.among([task])).resolves.toEqual(
      new Set([task.id]),
    );
  });
});
