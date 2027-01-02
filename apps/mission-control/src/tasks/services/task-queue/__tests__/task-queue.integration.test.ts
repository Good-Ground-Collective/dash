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
  taskIds,
} from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import { TasksDatabase } from '#src/tasks/__tests__/support/tasks-database.ts';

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

/** Ada's desk bench, as one that takes tasks. */
class DeskBench {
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
  'the model and effort of a retried task',
  () => {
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
