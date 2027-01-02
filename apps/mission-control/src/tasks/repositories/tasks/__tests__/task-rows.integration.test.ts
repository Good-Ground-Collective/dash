import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

import {
  founding,
  foundingDesk,
} from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import { TasksDatabase } from '#src/tasks/__tests__/support/tasks-database.ts';
import type { Task } from '#src/tasks/contracts/task.ts';
import { taskTable } from '#src/tasks/repositories/tasks/tasks-table.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');

const chosen = { model: 'claude-opus-5-6', effort: 'high' };

let store: TasksDatabase;

beforeAll(async () => {
  if (databaseUrl === null) return;
  store = await TasksDatabase.open({
    serverUrl: databaseUrl,
    name: 'task_rows',
  });
  await store.reset();
  await store.claudeTokens.holdOwnTokens();
}, 60_000);

afterAll(async () => {
  if (databaseUrl === null) return;
  await store.close();
});

class StoredTask {
  static read(taskId: string) {
    return store.tasks.find({ workspaceId: foundingWorkspaceId, taskId });
  }
}

describe.skipIf(databaseUrl === null)('the stored network of a task', () => {
  it('reads a row that holds none, as every earlier task does, as internet', async () => {
    const { id } = await TaskQueueing.queue(store);
    const rows = await store.database.system
      .select({ network: taskTable.network })
      .from(taskTable)
      .where(eq(taskTable.id, id));

    expect(rows).toEqual([{ network: null }]);
    await expect(StoredTask.read(id)).resolves.toMatchObject({
      network: 'internet',
    });
  });

  it('reads back local', async () => {
    const { id } = await TaskQueueing.queue(store, { network: 'local' });

    await expect(StoredTask.read(id)).resolves.toMatchObject({
      network: 'local',
    });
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

/** What Ada's desk bench does with a task in the stored queue. */
class DeskBench {
  static async claim(taskId: string): Promise<Task> {
    const result = await store.tasks.claim({
      ...foundingDesk,
      taskId,
      now: new Date(),
    });
    if (result.kind !== 'claimed') {
      throw new TypeError(`The claim came to ${result.kind}`);
    }
    return result.task;
  }
}

describe.skipIf(databaseUrl === null)(
  'the stored model and effort of a task',
  () => {
    it('holds neither for a task queued with none', async () => {
      const { id } = await TaskQueueing.queue(store);

      const rows = await store.database.system
        .select({ model: taskTable.model, effort: taskTable.effort })
        .from(taskTable)
        .where(eq(taskTable.id, id));

      expect(rows).toEqual([{ model: null, effort: null }]);
    });

    it('keeps both when a paused chat is queued and claimed again', async () => {
      const chat = await TaskQueueing.queue(store, { kind: 'chat', ...chosen });
      const first = await DeskBench.claim(chat.id);
      await store.tasks.applyUpdate({
        ...founding,
        taskId: chat.id,
        claimId: TaskQueueing.claimIdOf(first),
        state: 'resumable',
        sessionId: 'session-1',
        now: new Date(),
      });
      await store.chatTasks.resume({ ...founding, taskId: chat.id });

      const again = await DeskBench.claim(chat.id);

      expect(again).toMatchObject({ sessionId: 'session-1', ...chosen });
    });

    it('reads back an effort level newer than the known ones', async () => {
      const { id } = await TaskQueueing.queue(store, { effort: 'ultra' });

      await expect(StoredTask.read(id)).resolves.toMatchObject({
        effort: 'ultra',
      });
    });

    it('reads a model that its schema refuses as none', async () => {
      const { id } = await TaskQueueing.queue(store, {
        ...chosen,
        model: '-bad',
      });

      await expect(StoredTask.read(id)).resolves.toMatchObject({
        model: null,
        effort: chosen.effort,
      });
    });

    it('reads an effort that its schema refuses as none', async () => {
      const { id } = await TaskQueueing.queue(store, {
        ...chosen,
        effort: '',
      });

      await expect(StoredTask.read(id)).resolves.toMatchObject({
        model: chosen.model,
        effort: null,
      });
    });
  },
);
