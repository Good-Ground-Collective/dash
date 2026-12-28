import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';
import type { PostgresDatabase } from '#src/platform/services/database/database.ts';
import { researchThreadTable } from '#src/tasks/repositories/research-threads/research-threads-table.ts';
import type { RequestScopedWorkspace } from '#src/workspaces/__tests__/support/request-scoped/request-scoped-fixture.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { workspaceTable } from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

/**
 * The founding workspace and another one, each with a person, a GitHub connection and a research
 * thread.
 */
export class TwoSeededWorkspaces {
  static readonly OWN = TwoSeededWorkspaces.workspace(foundingWorkspaceId, '1');

  static readonly OTHER = TwoSeededWorkspaces.workspace(
    '80000000-0000-4000-8000-000000000002',
    '2',
  );

  static async seed(database: PostgresDatabase): Promise<void> {
    const system = database.system;
    for (const table of [connectionTable, researchThreadTable, userTable]) {
      await system.delete(table);
    }

    for (const workspace of [
      TwoSeededWorkspaces.OWN,
      TwoSeededWorkspaces.OTHER,
    ]) {
      const { workspaceId, userId, connectionId, threadId } = workspace;
      await system
        .insert(workspaceTable)
        .values({ id: workspaceId, name: workspaceId })
        .onConflictDoNothing();
      await system
        .insert(userTable)
        .values({ id: userId, name: userId, email: `${userId}@example.com` });
      await system.insert(connectionTable).values({
        id: connectionId,
        workspaceId,
        provider: 'github',
        kind: 'guest',
        accountExternalId: connectionId,
        accountLogin: 'acme',
        accountKind: 'organization',
        accountUrl: 'https://github.com/acme',
        connectedBy: userId,
      });
      await system.insert(researchThreadTable).values({
        id: threadId,
        workspaceId,
        ownerUserId: userId,
        title: 'A thread',
      });
    }
  }

  private static workspace(
    workspaceId: string,
    set: string,
  ): RequestScopedWorkspace {
    return {
      workspaceId,
      userId: `81000000-0000-4000-8000-00000000000${set}`,
      connectionId: `82000000-0000-4000-8000-00000000000${set}`,
      threadId: `83000000-0000-4000-8000-00000000000${set}`,
    };
  }
}
