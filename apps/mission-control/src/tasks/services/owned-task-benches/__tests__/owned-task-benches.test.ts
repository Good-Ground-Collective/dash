import { afterEach, describe, expect, it, vi } from 'vitest';

import { BenchNotFoundError } from '#src/benches/errors.ts';
import { TaskServicesWorld } from '#src/tasks/__tests__/support/services/task-services-world.ts';
import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TaskBenchNotPairedForTasksError } from '#src/tasks/errors.ts';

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
      ownerUserId: ada,
      question,
      benchId: taskIds.spareBench,
    });
    await expect(named).rejects.toThrow(TaskBenchNotPairedForTasksError);
    await expect(named).rejects.toMatchObject({
      statusCode: 422,
      code: 'TASK_BENCH_NOT_PAIRED',
    });
    await services.world.settings.put(ada, taskIds.spareBench);
    await expect(
      services.queue.create({ ownerUserId: ada, question }),
    ).rejects.toThrow(TaskBenchNotPairedForTasksError);

    expect(services.heard.changes).toEqual([]);
  });
});

describe('PrincipalOwnedTaskBenches follow-ups and retries', () => {
  it('refuses a follow-up and a retry onto an owned bench without bench:tasks', async () => {
    const services = new TaskServicesWorld({ unpairedBenches: spareUnpaired });
    services.startClock();
    const failed = await services.ended({ outcome: 'failed' });
    const heard = services.heard.changes.length;

    await expect(
      services.queue.followUp({
        ownerUserId: ada,
        threadId: failed.threadId,
        question,
        benchId: taskIds.spareBench,
      }),
    ).rejects.toThrow(TaskBenchNotPairedForTasksError);
    await expect(
      services.queue.retry({
        ownerUserId: ada,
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

describe('PrincipalOwnedTaskBenches default bench', () => {
  it('refuses to make an owned bench without bench:tasks the default, and leaves the default alone', async () => {
    const services = new TaskServicesWorld({ unpairedBenches: spareUnpaired });
    services.startClock();
    await services.settings.save({
      ownerUserId: ada,
      defaultBenchId: taskIds.deskBench,
    });

    await expect(
      services.settings.save({
        ownerUserId: ada,
        defaultBenchId: taskIds.spareBench,
      }),
    ).rejects.toThrow(TaskBenchNotPairedForTasksError);

    expect(
      (await services.settings.read({ ownerUserId: ada })).defaultBenchId,
    ).toBe(taskIds.deskBench);
  });
});

describe('PrincipalOwnedTaskBenches ownership', () => {
  it('answers "bench not found" before the scope check for a bench the person does not own', async () => {
    const services = new TaskServicesWorld({
      unpairedBenches: new Set([taskIds.graceBench]),
    });
    services.startClock();

    await expect(
      services.queue.create({
        ownerUserId: ada,
        question,
        benchId: taskIds.graceBench,
      }),
    ).rejects.toThrow(BenchNotFoundError);
  });

  it('still queues to an owned bench with bench:tasks', async () => {
    const services = new TaskServicesWorld({ unpairedBenches: spareUnpaired });
    services.startClock();

    const { task } = await services.queue.create({
      ownerUserId: ada,
      question,
      benchId: taskIds.deskBench,
    });

    expect(task.benchId).toBe(taskIds.deskBench);
  });
});
