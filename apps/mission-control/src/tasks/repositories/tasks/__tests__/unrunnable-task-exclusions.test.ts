import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
} from 'vitest';

import {
  taskEpoch,
  taskIds,
  TaskFixtures,
} from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import { TasksDatabase } from '#src/tasks/__tests__/support/tasks-database.ts';
import { TaskBenchPersonalError } from '#src/tasks/errors.ts';

const databaseUrl = inject('databaseUrl');
const colleagues = { ownerUserId: taskIds.grace };

let store: TasksDatabase;

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await TasksDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_personal_bench_exclusions',
    });
  }
});

beforeEach(async () => {
  if (databaseUrl !== null) {
    await store.reset();
  }
});

afterAll(async () => {
  if (databaseUrl !== null) {
    await store.close();
  }
});

describe.skipIf(databaseUrl === null)('A Personal bench', () => {
  it('is offered and claims only its pairer’s queued work', async () => {
    const own = await TaskQueueing.queue(store);
    const theirs = await TaskQueueing.queue(store, colleagues);
    await store.markPersonal(taskIds.deskBench);

    const offers = await store.tasks.offers(taskIds.deskBench, 10);
    const claim = await store.tasks.claim({
      benchId: taskIds.deskBench,
      taskId: theirs.id,
      now: taskEpoch,
    });

    expect(offers.map((task) => task.id)).toEqual([own.id]);
    expect(claim).toEqual({ kind: 'unavailable' });
  });

  it('keeps a colleague’s held task renewing, updating and finishing', async () => {
    const held = await TaskQueueing.claimed(store, {
      ...colleagues,
      now: taskEpoch,
    });
    const claim = {
      taskId: held.id,
      claimId: TaskQueueing.claimIdOf(held),
    };
    await store.markPersonal(taskIds.deskBench);

    const renewed = await store.tasks.renew({
      ...claim,
      now: TaskFixtures.after(10),
    });
    const updated = await store.tasks.applyUpdate({
      ...claim,
      state: 'running',
      now: TaskFixtures.after(20),
    });
    const finished = await store.tasks.finish({
      ...claim,
      benchId: taskIds.deskBench,
      outcome: 'done',
      answer: 'An answer.',
      now: TaskFixtures.after(30),
    });

    expect([renewed.kind, updated.kind]).toEqual(['held', 'held']);
    expect(finished).toMatchObject({ task: { state: 'done' } });
  });
});

describe.skipIf(databaseUrl === null)('Queueing to a Personal bench', () => {
  it('stores no task of a colleague’s, and stores its pairer’s', async () => {
    await store.markPersonal(taskIds.deskBench);

    await expect(TaskQueueing.queue(store, colleagues)).rejects.toThrow(
      TaskBenchPersonalError,
    );

    await expect(TaskQueueing.queue(store)).resolves.toMatchObject({
      benchId: taskIds.deskBench,
    });
    await expect(store.tasks.queuedWithBench()).resolves.toHaveLength(1);
  });
});
