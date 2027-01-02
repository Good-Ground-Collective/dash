import type { Installation } from '@dash/integrations-core';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
} from 'vitest';

import { DrizzleAgentProfileBenchRepository } from '#src/agent-profiles/repositories/agent-profile-benches/agent-profile-bench-repository.ts';
import { DrizzleAgentProfileRepository } from '#src/agent-profiles/repositories/agent-profiles/agent-profile-repository.ts';
import { RepositoryAgentProfileLookup } from '#src/agent-profiles/services/agent-profile-lookup/agent-profile-lookup.ts';
import { StoredClaudeTokenLabels } from '#src/agent-profiles/services/claude-token-labels/claude-token-labels.ts';
import { apiKeyScopes } from '#src/auth/definitions/api-key-scopes/api-key-scopes.ts';
import { DrizzleServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import { BenchFixtures } from '#src/benches/__tests__/support/bench-fixtures.ts';
import { DrizzleBenchStateRepository } from '#src/benches/repositories/bench-states/bench-state-repository.ts';
import { DrizzleConnectionRepository } from '#src/connections/repositories/connections/connection-repository.ts';
import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';
import {
  objectiveDetailTable,
  objectiveInitiativeTable,
  objectiveSyncTable,
} from '#src/objectives/repositories/objective-records/objective-records-table.ts';
import { HttpServer } from '#src/platform/exposures/http/http-server.ts';
import { InMemoryAgentGithubGrants } from '#src/tasks/__tests__/support/agents/in-memory-agent-github-grants.ts';
import { DatabaseTaskQueue } from '#src/tasks/__tests__/support/services/database-task-queue.ts';
import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TasksDatabase } from '#src/tasks/__tests__/support/tasks-database.ts';
import { preparationChatSchema } from '#src/tasks/missions/contracts/preparation-start-routes.ts';
import { TaskMissionsModule } from '#src/tasks/missions/module.ts';
import { ListenedTaskChanges } from '#src/tasks/services/task-changes/task-changes.ts';
import { DrizzleWorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');
const origin = 'http://localhost:3000';
const { ada, deskBench, otherWorkspace } = taskIds;

/** Mission Control serving only missions over Postgres, with Ada signed in, and an initiative with no open epic, so that a repository has to be chosen. */
class PreparationServer {
  static async seed(store: TasksDatabase): Promise<void> {
    const { database } = store;
    await database.system.delete(connectionTable);
    const connectionId = await PreparationServer.connect(store, {
      installationId: '1',
      repositories: [
        { fullName: 'Acme/App' },
        { fullName: 'acme/old', archived: true },
      ],
    });
    await PreparationServer.connect(store, {
      installationId: '2',
      repositories: [{ fullName: 'acme/paused' }],
      suspended: true,
    });
    await PreparationServer.connect(store, {
      installationId: '3',
      repositories: [{ fullName: 'acme/theirs' }],
      workspaceId: otherWorkspace,
    });
    await PreparationServer.seedInitiative(store, connectionId);
    await PreparationServer.seedBench(store);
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

  /** Asks at once, with a new agent, to prepare the initiative in each of `repositories`. */
  static async ask(store: TasksDatabase, repositories: string[]) {
    const agentId = await store.claudeTokens.addAgent();
    const app = await PreparationServer.serve(store);
    const answers = await Promise.all(
      repositories.map((repository) =>
        app.inject({
          method: 'POST',
          url: '/objectives/PVT_launch/mission/prepare',
          headers: { origin },
          payload: { agentId, benchId: deskBench, repository },
        }),
      ),
    );
    await app.close();
    return answers;
  }

  /** Stores the workspace's GitHub connection for the installation and answers its id. */
  private static async connect(
    store: TasksDatabase,
    props: {
      installationId: string;
      repositories: { fullName: string; archived?: boolean }[];
      suspended?: boolean;
      workspaceId?: string;
    },
  ): Promise<string> {
    const url = 'https://github.com/acme';
    const installation: Installation = {
      provider: 'github',
      externalId: props.installationId,
      url,
      account: {
        provider: 'github',
        externalId: props.installationId,
        url,
        login: 'acme',
        kind: 'organization',
      },
      repositorySelection: 'all',
      suspended: props.suspended ?? false,
      repositories: props.repositories.map((repository) => ({
        provider: 'github',
        externalId: repository.fullName,
        url,
        fullName: repository.fullName,
        defaultBranch: 'main',
        archived: repository.archived ?? false,
      })),
    };
    const connection = await new DrizzleConnectionRepository({
      database: store.database,
    }).saveOwned({
      provider: 'github',
      workspaceId: props.workspaceId ?? foundingWorkspaceId,
      connectedBy: ada,
      installation,
    });
    return connection.id;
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

  private static async seedBench(store: TasksDatabase): Promise<void> {
    const { database } = store;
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
          tasks: { ready: true, chat: true },
        },
      },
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
