import { artifactTable } from '#src/artifacts/repositories/artifacts/artifacts-table.ts';
import { artifactVersionTable } from '#src/artifacts/repositories/artifacts/artifact-versions-table.ts';
import type { DatabaseExecutor } from '#src/platform/services/database/database.ts';
import type { RequestScopedOwner } from '#src/workspaces/__tests__/support/request-scoped/request-scoped-owners.ts';

/** The artifact and version that the rows of the artifact tables hang from. */
export class ArtifactRequestScopedRows {
  static async artifact(
    executor: DatabaseExecutor,
    owner: RequestScopedOwner,
  ): Promise<void> {
    await executor.insert(artifactTable).values({
      id: owner.row,
      serviceProfileId: owner.bench,
      workspaceId: owner.workspaceId,
      sessionId: 'session',
      title: 'A page',
      kind: 'html',
      latestVersion: 1,
    });
  }

  /** The artifact with its first version. */
  static async version(
    executor: DatabaseExecutor,
    owner: RequestScopedOwner,
  ): Promise<void> {
    await ArtifactRequestScopedRows.artifact(executor, owner);
    await executor.insert(artifactVersionTable).values({
      id: owner.row,
      artifactId: owner.row,
      version: 1,
      title: 'A page',
      kind: 'html',
      widths: ['wide'],
      variants: [],
    });
  }
}
