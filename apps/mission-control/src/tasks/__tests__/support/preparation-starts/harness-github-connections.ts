import {
  InstallationFixtures,
  type ListedFixtureRepository,
} from '#src/tasks/__tests__/support/preparation-starts/installation-fixtures.ts';
import type { TasksHarness } from '#src/tasks/__tests__/support/tasks-harness.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

/** A GitHub connection as a test gives it to the tasks harness. */
export interface HarnessGithubConnection {
  installationId: string;
  repositories: ListedFixtureRepository[];
  suspended?: boolean;
  workspaceId?: string;
}

export class HarnessGithubConnections {
  /** Gives the workspace, the founding one unless said otherwise, a GitHub connection. */
  static async save(
    harness: TasksHarness,
    connection: HarnessGithubConnection,
  ): Promise<void> {
    await harness.connections.saveOwned({
      provider: 'github',
      workspaceId: connection.workspaceId ?? foundingWorkspaceId,
      connectedBy: harness.ownerId(),
      installation: InstallationFixtures.of(connection),
    });
  }
}
