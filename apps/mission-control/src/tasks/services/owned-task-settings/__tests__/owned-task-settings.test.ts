import { describe, expect, it } from 'vitest';

import { BenchNotFoundError } from '#src/benches/errors.ts';
import { TaskServicesWorld } from '#src/tasks/__tests__/support/services/task-services-world.ts';
import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';
import { defaultTaskBenchLimits } from '#src/tasks/definitions/task-limits/default-task-bench-limits.ts';
import { TaskBenchNotPairedForTasksError } from '#src/tasks/errors.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const ada = taskIds.ada;
const requester = { userId: ada, workspaceId: foundingWorkspaceId };
const untouched = { ...defaultTaskBenchLimits, maxSlots: 2 };
const chosen = {
  taskTimeLimitMinutes: 90,
  chatSilenceLimitMinutes: 20,
  chatIdleTimeoutMinutes: 5,
};

describe('StoredOwnedTaskSettings read', () => {
  it('answers the defaults for each bench of the workspace, and the chosen limits once saved', async () => {
    const services = new TaskServicesWorld();

    expect(await services.settings.read(requester)).toEqual({
      defaultBenchId: null,
      benches: [
        { benchId: taskIds.deskBench, ...untouched },
        { benchId: taskIds.spareBench, ...untouched },
        { benchId: taskIds.graceBench, ...untouched },
      ],
    });

    await services.settings.save({
      ...requester,
      defaultBenchId: null,
      benches: [{ benchId: taskIds.spareBench, ...chosen }],
    });

    expect(await services.settings.read(requester)).toEqual({
      defaultBenchId: null,
      benches: [
        { benchId: taskIds.deskBench, ...untouched },
        { benchId: taskIds.spareBench, ...chosen, maxSlots: 2 },
        { benchId: taskIds.graceBench, ...untouched },
      ],
    });
  });
});

describe('StoredOwnedTaskSettings save', () => {
  it('sets the default bench, and clears it with null', async () => {
    const services = new TaskServicesWorld();

    const set = await services.settings.save({
      ...requester,
      defaultBenchId: taskIds.spareBench,
    });
    expect(set.defaultBenchId).toBe(taskIds.spareBench);

    const cleared = await services.settings.save({
      ...requester,
      defaultBenchId: null,
    });
    expect(cleared.defaultBenchId).toBeNull();
  });

  it('answers "bench not found" and stores nothing for a bench of another workspace, as the default or among the limits', async () => {
    const services = new TaskServicesWorld({
      benchesElsewhere: new Set([taskIds.graceBench]),
    });
    await services.settings.save({
      ...requester,
      defaultBenchId: taskIds.deskBench,
    });
    const before = await services.settings.read(requester);

    await expect(
      services.settings.save({
        ...requester,
        defaultBenchId: taskIds.graceBench,
      }),
    ).rejects.toThrow(BenchNotFoundError);
    await expect(
      services.settings.save({
        ...requester,
        defaultBenchId: taskIds.spareBench,
        benches: [
          { benchId: taskIds.deskBench, ...chosen },
          { benchId: taskIds.graceBench, ...chosen },
        ],
      }),
    ).rejects.toThrow(BenchNotFoundError);

    expect(await services.settings.read(requester)).toEqual(before);
  });
});

describe('StoredOwnedTaskSettings save on an unpaired bench', () => {
  it('refuses a default bench without bench:tasks, and leaves the default alone', async () => {
    const services = new TaskServicesWorld({
      unpairedBenches: new Set([taskIds.spareBench]),
    });
    await services.settings.save({
      ...requester,
      defaultBenchId: taskIds.deskBench,
    });

    await expect(
      services.settings.save({
        ...requester,
        defaultBenchId: taskIds.spareBench,
      }),
    ).rejects.toThrow(TaskBenchNotPairedForTasksError);

    expect((await services.settings.read(requester)).defaultBenchId).toBe(
      taskIds.deskBench,
    );
  });
});

describe('StoredOwnedTaskSettings in another workspace of the same person', () => {
  const elsewhere = {
    ...requester,
    workspaceId: '00000000-0000-4000-8000-00000000000c',
  };

  it('shows no bench or default of the first workspace, and leaves its default when cleared', async () => {
    const services = new TaskServicesWorld();
    await services.settings.save({
      ...requester,
      defaultBenchId: taskIds.deskBench,
    });

    expect(
      await services.settings.save({ ...elsewhere, defaultBenchId: null }),
    ).toEqual({ defaultBenchId: null, benches: [] });
    await expect(
      services.settings.save({
        ...elsewhere,
        defaultBenchId: taskIds.deskBench,
      }),
    ).rejects.toThrow(BenchNotFoundError);
    expect(await services.settings.read(requester)).toMatchObject({
      defaultBenchId: taskIds.deskBench,
    });
    expect(
      await services.settings.save({ ...requester, defaultBenchId: null }),
    ).toMatchObject({ defaultBenchId: null });
  });
});

describe('StoredOwnedTaskSettings with a Personal bench', () => {
  const graces = { ...requester, userId: taskIds.grace };

  it('refuses it as a colleague’s default, and takes it as its pairer’s', async () => {
    const services = new TaskServicesWorld({
      personalBenches: new Set([taskIds.deskBench]),
    });

    await expect(
      services.settings.save({
        ...graces,
        defaultBenchId: taskIds.deskBench,
      }),
    ).rejects.toMatchObject({ statusCode: 409, code: 'TASK_BENCH_PERSONAL' });
    const mine = await services.settings.save({
      ...requester,
      defaultBenchId: taskIds.deskBench,
    });

    expect((await services.settings.read(graces)).defaultBenchId).toBeNull();
    expect(mine.defaultBenchId).toBe(taskIds.deskBench);
  });

  it('reads a colleague’s saved default as none once the bench turns Personal', async () => {
    const personal = new Set<string>();
    const services = new TaskServicesWorld({ personalBenches: personal });
    await services.settings.save({
      ...graces,
      defaultBenchId: taskIds.deskBench,
    });

    personal.add(taskIds.deskBench);

    expect((await services.settings.read(graces)).defaultBenchId).toBeNull();
  });
});
