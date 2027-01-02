import { eq } from 'drizzle-orm';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
} from 'vitest';

import { apiKeyScopes } from '#src/auth/definitions/api-key-scopes/api-key-scopes.ts';
import { DrizzleServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import { DatabaseTaskQueue } from '#src/tasks/__tests__/support/services/database-task-queue.ts';
import {
  founding,
  foundingDesk,
  taskIds,
} from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import { TasksDatabase } from '#src/tasks/__tests__/support/tasks-database.ts';
import type { Task } from '#src/tasks/contracts/task.ts';
import { taskTable } from '#src/tasks/repositories/tasks/tasks-table.ts';

const databaseUrl = inject('databaseUrl');

const chosen = { model: 'claude-opus-5-6', effort: 'high' };

let store: TasksDatabase;

beforeAll(async () => {
  if (databaseUrl === null) return;
  store = await TasksDatabase.open({
    serverUrl: databaseUrl,
    name: 'task_chat_settings',
  });
}, 60_000);

beforeEach(async () => {
  if (databaseUrl === null) return;
  await store.reset();
  await store.claudeTokens.holdOwnTokens();
});

afterAll(async () => {
  if (databaseUrl === null) return;
  await store.close();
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

  /** Lets work be queued to it, which `reset` leaves no bench able to take. */
  static async pairForTasks(): Promise<void> {
    await new DrizzleServicePrincipalRepository({
      database: store.database,
    }).updateScopes({
      id: taskIds.deskBench,
      scopes: apiKeyScopes.forPairedBench({
        harnessUpdate: false,
        tasks: true,
      }),
    });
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

    it('keeps both on the retry of a cancelled chat', async () => {
      await DeskBench.pairForTasks();
      const chat = await TaskQueueing.queue(store, { kind: 'chat', ...chosen });
      const asAda = { ...founding, userId: taskIds.ada };
      const queue = new DatabaseTaskQueue({ store });
      await queue.cancel({ ...asAda, taskId: chat.id });

      const retried = await queue.retry({ ...asAda, taskId: chat.id });

      await expect(
        store.tasks.find({ ...founding, taskId: retried.id }),
      ).resolves.toMatchObject({ origin: 'retry', ...chosen });
    });
  },
);
