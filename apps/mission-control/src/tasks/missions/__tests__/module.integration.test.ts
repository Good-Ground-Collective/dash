import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

import { DrizzleAgentProfileBenchRepository } from '#src/agent-profiles/repositories/agent-profile-benches/agent-profile-bench-repository.ts';
import { DrizzleAgentProfileRepository } from '#src/agent-profiles/repositories/agent-profiles/agent-profile-repository.ts';
import { RepositoryAgentProfileLookup } from '#src/agent-profiles/services/agent-profile-lookup/agent-profile-lookup.ts';
import { StoredClaudeTokenLabels } from '#src/agent-profiles/services/claude-token-labels/claude-token-labels.ts';
import { apiKeyScopes } from '#src/auth/definitions/api-key-scopes/api-key-scopes.ts';
import { DrizzleServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import { BenchFixtures } from '#src/benches/__tests__/support/bench-fixtures.ts';
import { DrizzleBenchStateRepository } from '#src/benches/repositories/bench-states/bench-state-repository.ts';
import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';
import {
  objectiveDetailTable,
  objectiveEpicTable,
  objectiveSyncTable,
} from '#src/objectives/repositories/objective-records/objective-records-table.ts';
import { HttpServer } from '#src/platform/exposures/http/http-server.ts';
import { InMemoryAgentGithubGrants } from '#src/tasks/__tests__/support/agents/in-memory-agent-github-grants.ts';
import { DatabaseTaskQueue } from '#src/tasks/__tests__/support/services/database-task-queue.ts';
import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TasksDatabase } from '#src/tasks/__tests__/support/tasks-database.ts';
import { startedMissionSchema } from '#src/tasks/missions/contracts/mission-start-routes.ts';
import { TaskMissionsModule } from '#src/tasks/missions/module.ts';
import { ListenedTaskChanges } from '#src/tasks/services/task-changes/task-changes.ts';
import { SeededConnection } from '#src/connections/__tests__/support/workspaces/seeded-connection.ts';
import { DrizzleWorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');
const origin = 'http://localhost:3000';
const { ada, deskBench } = taskIds;

/** Mission Control serving only missions over Postgres, with Ada signed in. */
class MissionServer {
  /** Stores an epic Ada can read, and a desk bench that is paired for tasks and reports chat. */
  static async seed(store: TasksDatabase): Promise<void> {
    const { database } = store;
    await database.system.delete(connectionTable);
    const connectionId = await SeededConnection.in(database, {
      provider: 'github',
      kind: 'owned',
      installationId: '1',
      accountExternalId: '1',
      accountLogin: 'acme',
      accountKind: 'organization',
      accountUrl: 'https://github.com/acme',
      settingsUrl: 'https://github.com/organizations/acme/settings',
      repositorySelection: 'all',
      connectedBy: ada,
    });
    await database.system.insert(objectiveEpicTable).values({
      connectionId,
      nodeId: 'I_epic',
      title: 'Missions',
      url: 'https://github.com/acme/app/issues/12',
      state: 'open',
      statusName: 'Todo',
      stage: 'todo',
      lastActivityAt: new Date(),
      syncedAt: new Date(),
    });
    await database.system.insert(objectiveSyncTable).values({
      connectionId,
      lastAttemptedAt: new Date(),
      lastSyncedAt: new Date(),
    });
    await MissionServer.seedHostEpic(store, connectionId);
    await new DrizzleServicePrincipalRepository({ database }).updateScopes({
      id: deskBench,
      scopes: apiKeyScopes.forPairedBench({
        harnessUpdate: false,
        tasks: true,
      }),
    });
    await new DrizzleBenchStateRepository({ database }).update({
      workspaceId: foundingWorkspaceId,
      principalId: deskBench,
      reportedAt: new Date(),
      change: {
        info: {
          ...BenchFixtures.info().payload,
          os: { name: 'darwin', version: '25.0' },
          tasks: { ready: true, chat: true },
        },
      },
    });
  }

  static async serve(store: TasksDatabase) {
    const { database } = store;
    return new HttpServer({
      config: {
        corsOrigins: [origin],
        environment: 'test',
        logLevel: 'silent',
      },
      modules: [
        TaskMissionsModule.on({
          database,
          auth: {
            identity: {
              session: async () => ({
                kind: 'user',
                principalId: ada,
                expiresAt: new Date(Date.now() + 60_000),
                workspaceId: foundingWorkspaceId,
              }),
            },
          },
          workspaces: {
            workspaces: new DrizzleWorkspaceRepository({ database }),
          },
          agentProfiles: {
            lookup: new RepositoryAgentProfileLookup({
              profiles: new DrizzleAgentProfileRepository({ database }),
              assignments: new DrizzleAgentProfileBenchRepository({ database }),
            }),
            githubGrants: new InMemoryAgentGithubGrants(),
            tokenSelection: store.claudeTokens.selection,
            claudeTokenLabels: new StoredClaudeTokenLabels({
              tokens: store.claudeTokens.tokens,
            }),
          },
          objectives: {
            dependencyCycles: { find: async () => [], findIn: async () => [] },
          },
          tasks: {
            changes: new ListenedTaskChanges(),
            queue: new DatabaseTaskQueue({ store }),
          },
        }),
      ],
    }).build();
  }

  /** A second epic Ada can read, marked for the host. */
  private static async seedHostEpic(
    store: TasksDatabase,
    connectionId: string,
  ): Promise<void> {
    const { system } = store.database;
    await system.insert(objectiveEpicTable).values({
      connectionId,
      nodeId: 'I_host_epic',
      title: 'Host work',
      url: 'https://github.com/acme/app/issues/13',
      state: 'open',
      statusName: 'Todo',
      stage: 'todo',
      lastActivityAt: new Date(),
      syncedAt: new Date(),
    });
    await system.insert(objectiveDetailTable).values({
      connectionId,
      nodeId: 'I_host_epic',
      level: 'epic',
      sandbox: 'host',
      syncedAt: new Date(),
    });
  }
}

describe.skipIf(databaseUrl === null)('TaskMissionsModule', () => {
  let store: TasksDatabase;
  beforeAll(async () => {
    store = await TasksDatabase.open({
      serverUrl: databaseUrl ?? '',
      name: 'dash_test_task_missions',
    });
    await store.reset();
    await MissionServer.seed(store);
  });
  afterAll(async () => {
    await store.close();
  });

  it('answers two concurrent starts with one 201 and one 409', async () => {
    const agentId = await store.claudeTokens.addAgent();
    const app = await MissionServer.serve(store);
    const start = () =>
      app.inject({
        method: 'POST',
        url: '/objectives/I_epic/mission/start',
        headers: { origin },
        payload: {
          agentId,
          benchId: deskBench,
          trustedLogins: ['octocat'],
          baseBranch: 'main',
          ticketsInFlight: 1,
        },
      });

    const answers = await Promise.all([start(), start()]);
    await app.close();

    expect(answers.map((answer) => answer.statusCode).sort()).toEqual([
      201, 409,
    ]);
    const [won] = answers.filter((answer) => answer.statusCode === 201);
    const [lost] = answers.filter((answer) => answer.statusCode === 409);
    expect(lost?.json()).toMatchObject({
      code: 'MISSION_ALREADY_RUNNING',
      ...won?.json(),
    });
    await expect(
      store.threads.list({ workspaceId: foundingWorkspaceId }),
    ).resolves.toHaveLength(1);
  });
});

describe.skipIf(databaseUrl === null)(
  'TaskMissionsModule and host marks',
  () => {
    let store: TasksDatabase;
    beforeAll(async () => {
      store = await TasksDatabase.open({
        serverUrl: databaseUrl ?? '',
        name: 'dash_test_task_mission_hosts',
      });
      await store.reset();
      await MissionServer.seed(store);
    });
    afterAll(async () => {
      await store.close();
    });

    it('runs a stored host mark on the host only once confirmed', async () => {
      const agentId = await store.claudeTokens.addAgent();
      const app = await MissionServer.serve(store);
      const start = (hostConfirmed: boolean) =>
        app.inject({
          method: 'POST',
          url: '/objectives/I_host_epic/mission/start',
          headers: { origin },
          payload: {
            agentId,
            benchId: deskBench,
            trustedLogins: ['octocat'],
            baseBranch: 'main',
            ticketsInFlight: 1,
            hostConfirmed,
          },
        });

      const unconfirmed = await start(false);
      const confirmed = await start(true);
      await app.close();

      expect(unconfirmed.json()).toMatchObject({
        code: 'TASK_HOST_NOT_CONFIRMED',
      });
      const { taskId } = startedMissionSchema.parse(confirmed.json());
      await expect(
        store.tasks.find({ workspaceId: foundingWorkspaceId, taskId }),
      ).resolves.toMatchObject({ mission: { settings: { sandbox: 'host' } } });
    });
  },
);
