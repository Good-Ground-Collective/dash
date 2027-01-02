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

import { SeededConnection } from '#src/connections/__tests__/support/workspaces/seeded-connection.ts';
import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';
import { connectionJiraCredentialTable } from '#src/connections/repositories/jira-sites/jira-sites-table.ts';
import {
  objectiveDetailTable,
  objectiveEpicTable,
  objectiveSyncTable,
} from '#src/objectives/repositories/objective-records/objective-records-table.ts';
import { PostgresMissionServer } from '#src/tasks/__tests__/support/missions/postgres-mission-server.ts';
import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TasksDatabase } from '#src/tasks/__tests__/support/tasks-database.ts';
import { startedMissionSchema } from '#src/tasks/missions/contracts/mission-start-routes.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');
const { deskBench } = taskIds;

/** A Jira epic beside a GitHub connection, so that a repository has to be picked. */
class JiraMission {
  static async seed(store: TasksDatabase): Promise<void> {
    const { system } = store.database;
    await system.delete(connectionTable);
    await PostgresMissionServer.connect(store, {
      installationId: '1',
      repositories: [{ fullName: 'Acme/App', defaultBranch: 'trunk' }],
    });
    const connectionId = await SeededConnection.in(store.database, {
      provider: 'jira',
      kind: 'owned',
      installationId: '2',
      accountExternalId: '2',
      accountLogin: 'acme',
      accountKind: 'organization',
      accountUrl: 'https://acme.atlassian.net',
      settingsUrl: 'https://acme.atlassian.net/jira/settings',
      repositorySelection: 'all',
      connectedBy: taskIds.ada,
    });
    await system.insert(objectiveEpicTable).values({
      connectionId,
      nodeId: 'APP-7',
      title: 'Missions',
      url: 'https://acme.atlassian.net/browse/APP-7',
      state: 'open',
      statusName: 'Todo',
      stage: 'todo',
      lastActivityAt: new Date(),
      syncedAt: new Date(),
    });
    await system.insert(objectiveDetailTable).values({
      connectionId,
      nodeId: 'APP-7',
      level: 'epic',
      syncedAt: new Date(),
    });
    await system.insert(objectiveSyncTable).values({
      connectionId,
      lastAttemptedAt: new Date(),
      lastSyncedAt: new Date(),
    });
    await PostgresMissionServer.seedBench(store);
  }

  /** Gives the Jira connection the site it reads, as the token `connectedBy` added. */
  static async holdSite(store: TasksDatabase, connectedBy: string) {
    const { system } = store.database;
    const [jira] = await system
      .select({ id: connectionTable.id })
      .from(connectionTable)
      .where(eq(connectionTable.provider, 'jira'));
    await system.insert(connectionJiraCredentialTable).values({
      connectionId: jira?.id ?? '',
      workspaceId: foundingWorkspaceId,
      connectedBy,
      site: 'acme.atlassian.net',
      email: 'person@example.com',
      sealedToken: 'v1.sealed',
      lastFour: 'abcd',
    });
  }

  static async start(store: TasksDatabase, repository?: string) {
    const agentId = await store.claudeTokens.addAgent();
    const app = await PostgresMissionServer.serve(store);
    const answer = await app.inject({
      method: 'POST',
      url: '/objectives/APP-7/mission/start',
      headers: { origin: PostgresMissionServer.ORIGIN },
      payload: {
        agentId,
        benchId: deskBench,
        trustedLogins: ['octocat'],
        ticketsInFlight: 1,
        repository,
      },
    });
    await app.close();
    return answer;
  }
}

describe.skipIf(databaseUrl === null)(
  'TaskMissionsModule mission repositories',
  () => {
    let store: TasksDatabase;
    beforeAll(async () => {
      store = await TasksDatabase.open({
        serverUrl: databaseUrl ?? '',
        name: 'dash_test_mission_starts',
      });
    });
    beforeEach(async () => {
      await store.database.system.delete(connectionTable);
      await store.reset();
      await JiraMission.seed(store);
    });
    afterAll(async () => {
      await store.close();
    });

    it('stores the picked repository and its default branch', async () => {
      const answer = await JiraMission.start(store, 'acme/app');

      const { taskId, threadId } = startedMissionSchema.parse(answer.json());
      await expect(
        store.tasks.find({ workspaceId: foundingWorkspaceId, taskId }),
      ).resolves.toMatchObject({
        repository: 'Acme/App',
        mission: { settings: { baseBranch: 'trunk' } },
      });
      await expect(
        store.threads.find({ workspaceId: foundingWorkspaceId, threadId }),
      ).resolves.toMatchObject({ repository: 'Acme/App' });
    });

    it.each([
      [
        'names a starter when only another member has a connection to the site',
        taskIds.grace,
        true,
      ],
      [
        'leaves a starter with their own connection unnamed',
        taskIds.ada,
        false,
      ],
    ])('%s', async (_, connectedBy, named) => {
      await JiraMission.holdSite(store, connectedBy);

      const answer = await JiraMission.start(store, 'acme/app');

      const { taskId } = startedMissionSchema.parse(answer.json());
      const task = await store.tasks.find({
        workspaceId: foundingWorkspaceId,
        taskId,
      });
      expect(task?.question.includes('Name them, "Ada"')).toBe(named);
    });

    it('refuses a start with no repository', async () => {
      const answer = await JiraMission.start(store);

      expect(answer.json()).toMatchObject({
        code: 'MISSION_REPOSITORY_REQUIRED',
      });
    });
  },
);
