import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TaskServicesWorld } from '#src/tasks/__tests__/support/services/task-services-world.ts';
import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

let services: TaskServicesWorld;
beforeEach(async () => {
  services = new TaskServicesWorld();
  await services.allowPersonalWork();
  services.startClock();
});
afterEach(() => {
  vi.useRealTimers();
});

const bench = taskIds.deskBench;

describe('LeasedBenchTaskQueue earlier turns', () => {
  it('carries the thread’s chain of earlier turns, oldest first, at most ten', async () => {
    const asked: { taskId: string; question: string; answer: string }[] = [];
    let threadId: string | undefined;
    for (let turn = 0; turn < 12; turn += 1) {
      const question = `Question ${turn}`;
      const answer = `Answer ${turn}`;
      const done = await services.ended({
        outcome: 'done',
        question,
        answer,
        threadId,
      });
      threadId = done.threadId;
      asked.push({ taskId: done.id, question, answer });
      services.clock.advance(1000);
    }
    const next = await services.asked({ question: 'Question 12', threadId });

    const message = await services.benchQueue.claim({
      workspaceId: foundingWorkspaceId,
      benchId: bench,
      taskId: next.id,
    });

    expect(message.payload.earlier).toEqual(asked.slice(2));
    expect(message.payload.parentTaskId).toBe(asked[11]?.taskId);
  });
});
