import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
} from 'vitest';

import { TaskSweepOnDbos } from '#src/tasks/__tests__/support/services/task-sweep-on-dbos.ts';
import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');
const sweep = new TaskSweepOnDbos({
  serverUrl: databaseUrl ?? 'postgres://unused@127.0.0.1/unused',
  name: 'dash_test_task_sweep',
});

beforeAll(async () => {
  if (databaseUrl !== null) {
    await sweep.launch();
  }
});

let startedAt = new Date(0);
beforeEach(async () => {
  if (databaseUrl !== null) {
    startedAt = await sweep.begin();
  }
});

afterAll(async () => {
  await sweep.stop();
});

describe.skipIf(databaseUrl === null)('The task sweep on DBOS', () => {
  it('fails a task whose lease lapsed when the minute’s tick fires', async () => {
    const task = await TaskQueueing.claimed(sweep.database, {
      now: startedAt,
    });

    await sweep.tick(new Date(startedAt.getTime() + 180_000));

    expect(
      await sweep.database.tasks.find({
        workspaceId: foundingWorkspaceId,
        taskId: task.id,
      }),
    ).toMatchObject({
      state: 'failed',
      failureReason: 'bench_lost',
    });
    expect(sweep.heard.endings).toEqual([{ taskId: task.id, state: 'failed' }]);
  }, 30_000);
});
