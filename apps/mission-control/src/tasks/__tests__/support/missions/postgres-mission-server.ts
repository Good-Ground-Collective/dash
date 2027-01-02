import { DrizzleAgentProfileBenchRepository } from '#src/agent-profiles/repositories/agent-profile-benches/agent-profile-bench-repository.ts';
import { DrizzleAgentProfileRepository } from '#src/agent-profiles/repositories/agent-profiles/agent-profile-repository.ts';
import { RepositoryAgentProfileLookup } from '#src/agent-profiles/services/agent-profile-lookup/agent-profile-lookup.ts';
import { StoredClaudeTokenLabels } from '#src/agent-profiles/services/claude-token-labels/claude-token-labels.ts';
import { apiKeyScopes } from '#src/auth/definitions/api-key-scopes/api-key-scopes.ts';
import { DrizzleServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import { BenchFixtures } from '#src/benches/__tests__/support/bench-fixtures.ts';
import { DrizzleBenchStateRepository } from '#src/benches/repositories/bench-states/bench-state-repository.ts';
import { DrizzleConnectionRepository } from '#src/connections/repositories/connections/connection-repository.ts';
import { HttpServer } from '#src/platform/exposures/http/http-server.ts';
import { InMemoryAgentGithubGrants } from '#src/tasks/__tests__/support/agents/in-memory-agent-github-grants.ts';
import type { HarnessGithubConnection } from '#src/tasks/__tests__/support/preparation-starts/harness-github-connections.ts';
import { InstallationFixtures } from '#src/tasks/__tests__/support/preparation-starts/installation-fixtures.ts';
import { DatabaseTaskQueue } from '#src/tasks/__tests__/support/services/database-task-queue.ts';
import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';
import type { TasksDatabase } from '#src/tasks/__tests__/support/tasks-database.ts';
import { TaskMissionsModule } from '#src/tasks/missions/module.ts';
import { ListenedTaskChanges } from '#src/tasks/services/task-changes/task-changes.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { DrizzleWorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';

const { ada, deskBench } = taskIds;

/** Mission Control serving only missions over Postgres, with Ada signed in. */
export class PostgresMissionServer {
  static readonly ORIGIN = 'http://localhost:3000';

  static async serve(store: TasksDatabase) {
    const { database } = store;
    return new HttpServer({
      config: {
        corsOrigins: [PostgresMissionServer.ORIGIN],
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

  /** Stores a workspace's GitHub connection, Ada's unless said otherwise, and answers its id. */
  static async connect(
    store: TasksDatabase,
    props: HarnessGithubConnection,
  ): Promise<string> {
    const connection = await new DrizzleConnectionRepository({
      database: store.database,
    }).saveOwned({
      provider: 'github',
      workspaceId: props.workspaceId ?? foundingWorkspaceId,
      connectedBy: ada,
      installation: InstallationFixtures.of(props),
    });
    return connection.id;
  }

  /** Pairs the desk bench for tasks and has it report chat. */
  static async seedBench(store: TasksDatabase): Promise<void> {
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
