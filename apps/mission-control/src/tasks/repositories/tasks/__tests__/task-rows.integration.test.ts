import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import { TasksDatabase } from '#src/tasks/__tests__/support/tasks-database.ts';
import { taskTable } from '#src/tasks/repositories/tasks/tasks-table.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');

describe.skipIf(databaseUrl === null)('the stored network of a task', () => {
  let store: TasksDatabase;

  beforeAll(async () => {
    store = await TasksDatabase.open({
      serverUrl: String(databaseUrl),
      name: 'task_rows_network',
    });
    await store.reset();
  }, 60_000);

  afterAll(async () => {
    await store.close();
  });

  function read(taskId: string) {
    return store.tasks.find({ workspaceId: foundingWorkspaceId, taskId });
  }

  it('reads a row that holds none, as every earlier task does, as internet', async () => {
    const { id } = await TaskQueueing.queue(store);
    const rows = await store.database.system
      .select({ network: taskTable.network })
      .from(taskTable)
      .where(eq(taskTable.id, id));

    expect(rows).toEqual([{ network: null }]);
    await expect(read(id)).resolves.toMatchObject({ network: 'internet' });
  });

  it('reads back local', async () => {
    const { id } = await TaskQueueing.queue(store, { network: 'local' });

    await expect(read(id)).resolves.toMatchObject({ network: 'local' });
  });

  it('refuses a value that is neither word', async () => {
    const { id } = await TaskQueueing.queue(store);

    await expect(
      store.database.system.execute(
        `update task set network = 'lan' where id = '${id}'`,
      ),
    ).rejects.toMatchObject({
      cause: { constraint: 'task_network_check' },
    });
  });
});
