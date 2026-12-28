import type { PostgresDatabase } from '#src/platform/services/database/database.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { workspaceTable } from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

/** The founding workspace's row, which service accounts in a test database belong to. A migrated test database has no person at migration time, so it starts without one. */
export class SeededFoundingWorkspace {
  static async in(database: PostgresDatabase): Promise<void> {
    await database.system
      .insert(workspaceTable)
      .values({ id: foundingWorkspaceId, name: 'Good Ground Collective' })
      .onConflictDoNothing();
  }
}
