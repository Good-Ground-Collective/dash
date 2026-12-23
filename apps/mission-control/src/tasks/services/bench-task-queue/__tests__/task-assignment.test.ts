import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TaskServicesWorld } from '#src/tasks/__tests__/support/services/task-services-world.ts';
import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TaskNotClaimableError } from '#src/tasks/errors.ts';
import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';

let services: TaskServicesWorld;
beforeEach(() => {
  services = new TaskServicesWorld();
  services.startClock();
});
afterEach(() => {
  vi.useRealTimers();
});

const bench = taskIds.deskBench;

describe('TaskAssignment limits', () => {
  it("carries the bench's own limits, and the chat limits for a chat", async () => {
    await services.world.benchSettings.put(taskIds.ada, bench, {
      taskTimeLimitMinutes: 45,
      chatSilenceLimitMinutes: 90,
      chatIdleTimeoutMinutes: 10,
    });
    const research = await services.asked();
    services.capableBenches.allow(bench);
    const chat = await TaskQueueing.queue(services.world, { kind: 'chat' });

    const researchMessage = await services.benchQueue.claim({
      benchId: bench,
      taskId: research.id,
    });
    const chatMessage = await services.benchQueue.claim({
      benchId: bench,
      taskId: chat.id,
    });

    expect(researchMessage.payload.limits).toEqual({
      maxRunSeconds: 2700,
      permissionWaitSeconds: 900,
    });
    expect(chatMessage.payload.limits).toEqual({
      maxRunSeconds: 2700,
      permissionWaitSeconds: 900,
      silenceLimitSeconds: 5400,
      idleTimeoutSeconds: 600,
    });
  });
});

describe('TaskAssignment agent', () => {
  it('names the agent in a 1.2 message, and no agent for its owner’s own task', async () => {
    const agentId = services.agents.add({ ownerUserId: taskIds.ada });
    services.capableBenches.allowAgents(bench);
    const own = await services.asked();
    const { task } = await services.queue.create({
      ownerUserId: taskIds.ada,
      question: 'As the researcher?',
      benchId: bench,
      agentId,
    });

    const ownMessage = await services.benchQueue.claim({
      benchId: bench,
      taskId: own.id,
    });
    const agentMessage = await services.benchQueue.claim({
      benchId: bench,
      taskId: task.id,
    });

    expect(agentMessage.schemaVersion).toBe('1.2');
    expect(agentMessage.payload.agentId).toBe(agentId);
    expect(ownMessage.payload.agentId).toBeUndefined();
  });
});

describe('TaskAssignment agent offers', () => {
  it('offers and hands an agent task only to a bench that runs agents', async () => {
    const { task } = await services.queue.create({
      ownerUserId: taskIds.ada,
      question: 'As the researcher?',
      benchId: bench,
      agentId: services.agents.add({ ownerUserId: taskIds.ada }),
    });

    const before = await services.benchQueue.offers({ benchId: bench });
    await expect(
      services.benchQueue.claim({ benchId: bench, taskId: task.id }),
    ).rejects.toThrow(TaskNotClaimableError);
    services.capableBenches.allowAgents(bench);
    const after = await services.benchQueue.offers({ benchId: bench });

    expect(before.offers).toEqual([]);
    expect(await services.stored(task.id)).toMatchObject({ state: 'queued' });
    expect(after.offers.map((offer) => offer.taskId)).toEqual([task.id]);
  });
});
