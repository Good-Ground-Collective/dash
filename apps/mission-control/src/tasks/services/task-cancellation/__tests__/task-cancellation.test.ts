import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TaskServicesWorld } from '#src/tasks/__tests__/support/services/task-services-world.ts';
import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TaskAlreadyEndedError } from '#src/tasks/errors.ts';

let services: TaskServicesWorld;
beforeEach(async () => {
  services = new TaskServicesWorld();
  await services.allowPersonalWork();
  services.startClock();
});
afterEach(() => {
  vi.useRealTimers();
});

const ada = taskIds.ada;

describe('StoredTaskCancellation', () => {
  it('cancels a queued task at once', async () => {
    const queued = await services.asked();

    const cancelled = await services.queue.cancel({
      userId: ada,
      workspaceId: foundingWorkspaceId,
      taskId: queued.id,
    });

    expect(cancelled.state).toBe('cancelled');
    await expect(
      services.queue.cancel({
        userId: ada,
        workspaceId: foundingWorkspaceId,
        taskId: queued.id,
      }),
    ).rejects.toThrow(TaskAlreadyEndedError);
  });

  it('asks a running task to stop, and its next renewal says so', async () => {
    const { task, claimId } = await services.claimed();
    const renewal = { benchId: taskIds.deskBench, taskId: task.id, claimId };
    expect(
      await services.benchQueue.renew({
        workspaceId: foundingWorkspaceId,
        ...renewal,
      }),
    ).toMatchObject({
      cancelRequested: false,
    });

    const requested = await services.queue.cancel({
      userId: ada,
      workspaceId: foundingWorkspaceId,
      taskId: task.id,
    });

    expect(requested).toMatchObject({
      state: 'running',
      cancelRequestedAt: services.clock.now(),
    });
    expect(
      await services.benchQueue.renew({
        workspaceId: foundingWorkspaceId,
        ...renewal,
      }),
    ).toMatchObject({
      cancelRequested: true,
    });
  });
});
