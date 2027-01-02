import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
} from 'vitest';

import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';
import {
  objectiveDetailTable,
  objectiveInitiativeTable,
  objectiveSyncTable,
} from '#src/objectives/repositories/objective-records/objective-records-table.ts';
import { PostgresMissionServer } from '#src/tasks/__tests__/support/missions/postgres-mission-server.ts';
import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TasksDatabase } from '#src/tasks/__tests__/support/tasks-database.ts';
import { preparationChatSchema } from '#src/tasks/missions/contracts/preparation-start-routes.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');
const { deskBench, otherWorkspace } = taskIds;

/** Connections, a bench and an initiative with no open epic, so that a repository has to be chosen. */
class PreparationServer {
  static async seed(store: TasksDatabase): Promise<void> {
    const { database } = store;
    await database.system.delete(connectionTable);
    const connectionId = await PostgresMissionServer.connect(store, {
      installationId: '1',
      repositories: [
        { fullName: 'Acme/App' },
        { fullName: 'acme/old', archived: true },
      ],
    });
    await PostgresMissionServer.connect(store, {
      installationId: '2',
      repositories: [{ fullName: 'acme/paused' }],
      suspended: true,
    });
    await PostgresMissionServer.connect(store, {
      installationId: '3',
      repositories: [{ fullName: 'acme/theirs' }],
      workspaceId: otherWorkspace,
    });
    await PreparationServer.seedInitiative(store, connectionId);
    await PostgresMissionServer.seedBench(store);
  }

  /** Asks at once, with a new agent, to prepare the initiative in each of `repositories`. */
  static async ask(store: TasksDatabase, repositories: string[]) {
    const agentId = await store.claudeTokens.addAgent();
    const app = await PostgresMissionServer.serve(store);
    const answers = await Promise.all(
      repositories.map((repository) =>
        app.inject({
          method: 'POST',
          url: '/objectives/PVT_launch/mission/prepare',
          headers: { origin: PostgresMissionServer.ORIGIN },
          payload: { agentId, benchId: deskBench, repository },
        }),
      ),
    );
    await app.close();
    return answers;
  }

  private static async seedInitiative(
    store: TasksDatabase,
    connectionId: string,
  ): Promise<void> {
    const { system } = store.database;
    await system.insert(objectiveInitiativeTable).values({
      connectionId,
      nodeId: 'PVT_launch',
      title: 'Launch',
      url: 'https://github.com/orgs/acme/projects/2',
      state: 'open',
      statusName: 'Todo',
      stage: 'todo',
      lastActivityAt: new Date(),
      syncedAt: new Date(),
    });
    await system.insert(objectiveDetailTable).values({
      connectionId,
      nodeId: 'PVT_launch',
      level: 'initiative',
      syncedAt: new Date(),
    });
    await system.insert(objectiveSyncTable).values({
      connectionId,
      lastAttemptedAt: new Date(),
      lastSyncedAt: new Date(),
    });
  }
}

describe.skipIf(databaseUrl === null)(
  'TaskMissionsModule preparation chats',
  () => {
    let store: TasksDatabase;
    beforeAll(async () => {
      store = await TasksDatabase.open({
        serverUrl: databaseUrl ?? '',
        name: 'dash_test_preparation_starts',
      });
    });
    beforeEach(async () => {
      await store.reset();
      await PreparationServer.seed(store);
    });
    afterAll(async () => {
      await store.close();
    });

    it('answers two requests at once with one chat', async () => {
      const answers = await PreparationServer.ask(store, [
        'acme/app',
        'acme/app',
      ]);

      expect(answers.map((answer) => answer.statusCode).sort()).toEqual([
        200, 201,
      ]);
      expect(answers[0]?.json()).toEqual(answers[1]?.json());
      await expect(
        store.threads.list({ workspaceId: foundingWorkspaceId }),
      ).resolves.toHaveLength(1);
    });

    it('stores the chosen repository as the connection spells it', async () => {
      const [answer] = await PreparationServer.ask(store, ['acme/app']);

      const { taskId } = preparationChatSchema.parse(answer?.json());
      await expect(
        store.tasks.find({ workspaceId: foundingWorkspaceId, taskId }),
      ).resolves.toMatchObject({
        repository: 'Acme/App',
        preparationObjectiveId: 'PVT_launch',
      });
    });

    it.each([
      ['archived', 'acme/old'],
      ['on a suspended connection', 'acme/paused'],
      ['another workspace’s', 'acme/theirs'],
    ])('refuses a repository that is %s', async (_, repository) => {
      const [answer] = await PreparationServer.ask(store, [repository]);

      expect(answer?.json()).toMatchObject({
        code: 'PREPARATION_REPOSITORY_UNAVAILABLE',
      });
    });
  },
);
