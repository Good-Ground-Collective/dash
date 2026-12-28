import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AgentProfileNotFoundError } from '#src/agent-profiles/errors.ts';
import { BenchNotFoundError } from '#src/benches/errors.ts';
import { TaskServicesWorld } from '#src/tasks/__tests__/support/services/task-services-world.ts';
import {
  taskIds,
  founding,
} from '#src/tasks/__tests__/support/task-fixtures.ts';
import {
  TaskBenchNotAssignedError,
  TaskNoBenchError,
} from '#src/tasks/errors.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const { ada, deskBench, spareBench, graceBench } = taskIds;
const asAda = { userId: ada, workspaceId: foundingWorkspaceId };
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

/** What the routing tests do as Ada. */
class AdaWork {
  static async create(props: { agentId: string; benchId?: string }) {
    const request = {
      ...asAda,
      question,
      ...props,
    };
    return (await services.queue.create(request)).task;
  }

  /** An agent of Ada's that may run on her spare bench alone. */
  static spareAgent(): string {
    return services.agents.add({
      benchIds: [spareBench],
      defaultBenchId: spareBench,
    });
  }
}

describe('AgentTaskRouting for a new task', () => {
  it("goes to the agent's default bench rather than the owner's", async () => {
    await services.world.settings.put({
      ownerUserId: ada,
      workspaceId: foundingWorkspaceId,
      defaultBenchId: deskBench,
    });
    const agentId = AdaWork.spareAgent();

    const task = await AdaWork.create({ agentId });

    expect(task).toMatchObject({ agentId, benchId: spareBench });
  });

  it("goes to the owner's default bench when the agent has none", async () => {
    await services.world.settings.put({
      ownerUserId: ada,
      workspaceId: foundingWorkspaceId,
      defaultBenchId: deskBench,
    });
    const agentId = services.agents.add({});

    await expect(AdaWork.create({ agentId })).resolves.toMatchObject({
      benchId: deskBench,
    });
  });

  it('asks for a bench when neither the agent nor the owner has a default', async () => {
    const agentId = services.agents.add({});

    await expect(AdaWork.create({ agentId })).rejects.toThrow(TaskNoBenchError);
  });
});

describe('AgentTaskRouting and another workspace', () => {
  it("answers another workspace's bench as not found, assigned or not", async () => {
    services = new TaskServicesWorld({
      benchesElsewhere: new Set([graceBench]),
    });
    services.startClock();

    await expect(
      AdaWork.create({ agentId: AdaWork.spareAgent(), benchId: graceBench }),
    ).rejects.toThrow(BenchNotFoundError);
  });
});

describe('AgentTaskRouting over an agent’s assigned benches', () => {
  it('takes any owned bench for an agent with no assigned benches', async () => {
    const agentId = services.agents.add({});

    await expect(
      AdaWork.create({ agentId, benchId: spareBench }),
    ).resolves.toMatchObject({ benchId: spareBench });
  });

  it('refuses a bench the agent is not assigned to, and stores nothing', async () => {
    const refused = AdaWork.create({
      agentId: AdaWork.spareAgent(),
      benchId: deskBench,
    });

    await expect(refused).rejects.toThrow(TaskBenchNotAssignedError);
    await expect(refused).rejects.toMatchObject({
      statusCode: 409,
      code: 'BENCH_NOT_ASSIGNED',
    });
    expect(services.heard.changes).toEqual([]);
  });

  it("refuses the owner's default for an agent with no default that is not assigned there, and stores nothing", async () => {
    await services.world.settings.put({
      ownerUserId: ada,
      workspaceId: foundingWorkspaceId,
      defaultBenchId: deskBench,
    });
    const agentId = services.agents.add({
      benchIds: [spareBench],
    });

    await expect(AdaWork.create({ agentId })).rejects.toThrow(
      TaskBenchNotAssignedError,
    );
    expect(services.heard.changes).toEqual([]);
    await expect(services.world.threads.list(asAda)).resolves.toEqual([]);
  });

  it("takes the owner's default for an agent with no default that is assigned there", async () => {
    await services.world.settings.put({
      ownerUserId: ada,
      workspaceId: foundingWorkspaceId,
      defaultBenchId: deskBench,
    });
    const agentId = services.agents.add({
      benchIds: [spareBench, deskBench],
    });

    await expect(AdaWork.create({ agentId })).resolves.toMatchObject({
      benchId: deskBench,
    });
  });
});

describe('AgentTaskRouting and an agent it cannot run', () => {
  it('refuses an archived, unknown or other workspace’s agent', async () => {
    const refused = [
      services.agents.add({ archived: true }),
      services.agents.add({
        workspaceId: '00000000-0000-4000-8000-0000000000b1',
      }),
      '00000000-0000-4000-8000-0000000000a9',
    ];

    for (const agentId of refused) {
      await expect(
        AdaWork.create({ agentId, benchId: deskBench }),
      ).rejects.toThrow(AgentProfileNotFoundError);
    }
    expect(services.heard.changes).toEqual([]);
  });
});

describe('AgentTaskRouting for a follow-up', () => {
  const asked = async (agentId: string) => {
    services.capableBenches.allowAgents(spareBench);
    await services.world.claudeTokens.lend({ agentId });
    const task = await AdaWork.create({ agentId });
    const spare = { ...founding, benchId: spareBench };
    const { payload } = await services.benchQueue.claim({
      ...spare,
      taskId: task.id,
    });
    await services.benchQueue.finish({
      ...spare,
      taskId: task.id,
      claimId: payload.claimId,
      outcome: 'done',
      answer: 'An answer.',
    });
    return task;
  };

  it("inherits the parent task's agent and goes to its default bench", async () => {
    const agentId = AdaWork.spareAgent();
    const parent = await asked(agentId);

    const task = await services.queue.followUp({
      ...asAda,
      threadId: parent.threadId,
      question,
    });

    expect(task).toMatchObject({
      parentTaskId: parent.id,
      agentId,
      benchId: spareBench,
    });
  });

  it('runs as the agent given in place of the parent’s', async () => {
    const parent = await asked(AdaWork.spareAgent());
    const agentId = services.agents.add({
      benchIds: [deskBench],
      defaultBenchId: deskBench,
    });

    const task = await services.queue.followUp({
      ...asAda,
      threadId: parent.threadId,
      question,
      agentId,
    });

    expect(task).toMatchObject({ agentId, benchId: deskBench });
  });

  it('refuses to inherit an agent archived since', async () => {
    const agentId = AdaWork.spareAgent();
    const parent = await asked(agentId);
    services.agents.archive(agentId);

    await expect(
      services.queue.followUp({
        ...asAda,
        threadId: parent.threadId,
        question,
      }),
    ).rejects.toThrow(AgentProfileNotFoundError);
  });
});

describe('AgentTaskRouting for a retry', () => {
  const cancelled = async (props: { agentId: string; benchId?: string }) => {
    const task = await AdaWork.create(props);
    return services.queue.cancel({
      userId: ada,
      workspaceId: foundingWorkspaceId,
      taskId: task.id,
    });
  };

  it('keeps the agent and the bench it ran on', async () => {
    const agentId = services.agents.add({});
    const failed = await cancelled({ agentId, benchId: spareBench });

    const task = await services.queue.retry({
      ...asAda,
      taskId: failed.id,
    });

    expect(task).toMatchObject({ agentId, benchId: spareBench });
  });

  it('goes to the default bench when the agent may no longer run on the previous one', async () => {
    const agentId = services.agents.add({});
    const failed = await cancelled({ agentId, benchId: deskBench });
    services.agents.reassign({
      agentProfileId: agentId,
      benchIds: [spareBench],
      defaultBenchId: spareBench,
    });

    await expect(
      services.queue.retry({
        ...asAda,
        taskId: failed.id,
      }),
    ).resolves.toMatchObject({ agentId, benchId: spareBench });
  });

  it('keeps a previous bench that is still assigned, over the default', async () => {
    const agentId = services.agents.add({});
    const failed = await cancelled({ agentId, benchId: deskBench });
    services.agents.reassign({
      agentProfileId: agentId,
      benchIds: [spareBench, deskBench],
      defaultBenchId: spareBench,
    });

    await expect(
      services.queue.retry({
        ...asAda,
        taskId: failed.id,
      }),
    ).resolves.toMatchObject({ agentId, benchId: deskBench });
  });

  it('routes a newly named agent by its own benches', async () => {
    const first = services.agents.add({});
    const failed = await cancelled({ agentId: first, benchId: deskBench });
    const agentId = AdaWork.spareAgent();

    const task = await services.queue.retry({
      ...asAda,
      taskId: failed.id,
      agentId,
    });

    expect(task).toMatchObject({ agentId, benchId: spareBench });
  });
});
