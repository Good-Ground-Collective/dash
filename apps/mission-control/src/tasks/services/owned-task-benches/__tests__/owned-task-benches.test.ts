import { afterEach, describe, expect, it, vi } from 'vitest';

import { BenchNotFoundError } from '#src/benches/errors.ts';
import { TaskServicesWorld } from '#src/tasks/__tests__/support/services/task-services-world.ts';
import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';
import {
  TaskBenchNotPairedForTasksError,
  TaskNoBenchError,
} from '#src/tasks/errors.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const ada = taskIds.ada;
const question = 'Which queue suits a long run?';
const spareUnpaired = new Set([taskIds.spareBench]);

afterEach(() => {
  vi.useRealTimers();
});

describe('PrincipalOwnedTaskBenches creating', () => {
  it('refuses to create a task on an owned bench without bench:tasks, named or default', async () => {
    const services = new TaskServicesWorld({ unpairedBenches: spareUnpaired });
    services.startClock();

    const named = services.queue.create({
      userId: ada,
      workspaceId: foundingWorkspaceId,
      question,
      benchId: taskIds.spareBench,
    });
    await expect(named).rejects.toThrow(TaskBenchNotPairedForTasksError);
    await expect(named).rejects.toMatchObject({
      statusCode: 422,
      code: 'TASK_BENCH_NOT_PAIRED',
    });
    await services.world.settings.put({
      ownerUserId: ada,
      workspaceId: foundingWorkspaceId,
      defaultBenchId: taskIds.spareBench,
    });
    await expect(
      services.queue.create({
        userId: ada,
        workspaceId: foundingWorkspaceId,
        question,
      }),
    ).rejects.toThrow(TaskBenchNotPairedForTasksError);

    expect(services.heard.changes).toEqual([]);
  });
});

describe('PrincipalOwnedTaskBenches follow-ups and retries', () => {
  it('refuses a follow-up and a retry onto an owned bench without bench:tasks', async () => {
    const services = new TaskServicesWorld({ unpairedBenches: spareUnpaired });
    await services.allowPersonalWork();
    services.startClock();
    const failed = await services.ended({ outcome: 'failed' });
    const heard = services.heard.changes.length;

    await expect(
      services.queue.followUp({
        userId: ada,
        workspaceId: foundingWorkspaceId,
        threadId: failed.threadId,
        question,
        benchId: taskIds.spareBench,
      }),
    ).rejects.toThrow(TaskBenchNotPairedForTasksError);
    await expect(
      services.queue.retry({
        userId: ada,
        workspaceId: foundingWorkspaceId,
        taskId: failed.id,
        benchId: taskIds.spareBench,
      }),
    ).rejects.toThrow(TaskBenchNotPairedForTasksError);

    expect(await services.world.tasks.listForThread(failed.threadId)).toEqual([
      failed,
    ]);
    expect(services.heard.changes).toHaveLength(heard);
  });
});

describe('PrincipalOwnedTaskBenches ownership', () => {
  it('answers "bench not found" before the scope check for a bench of another workspace', async () => {
    const services = new TaskServicesWorld({
      unpairedBenches: new Set([taskIds.graceBench]),
      benchesElsewhere: new Set([taskIds.graceBench]),
    });
    services.startClock();

    await expect(
      services.queue.create({
        userId: ada,
        workspaceId: foundingWorkspaceId,
        question,
        benchId: taskIds.graceBench,
      }),
    ).rejects.toThrow(BenchNotFoundError);
  });

  it('still queues to an owned bench with bench:tasks', async () => {
    const services = new TaskServicesWorld({ unpairedBenches: spareUnpaired });
    services.startClock();

    const { task } = await services.queue.create({
      userId: ada,
      workspaceId: foundingWorkspaceId,
      question,
      benchId: taskIds.deskBench,
    });

    expect(task.benchId).toBe(taskIds.deskBench);
  });
});

describe('PrincipalOwnedTaskBenches in another workspace of the same person', () => {
  const elsewhere = {
    userId: ada,
    workspaceId: '00000000-0000-4000-8000-00000000000c',
  };

  it('neither takes a bench of the first workspace by name nor as the default', async () => {
    const services = new TaskServicesWorld();
    services.startClock();
    await services.world.settings.put({
      ownerUserId: ada,
      workspaceId: foundingWorkspaceId,
      defaultBenchId: taskIds.deskBench,
    });

    await expect(
      services.queue.create({
        ...elsewhere,
        question,
        benchId: taskIds.deskBench,
      }),
    ).rejects.toThrow(BenchNotFoundError);
    await expect(
      services.queue.create({ ...elsewhere, question }),
    ).rejects.toThrow(TaskNoBenchError);

    expect(services.heard.changes).toEqual([]);
  });
});
