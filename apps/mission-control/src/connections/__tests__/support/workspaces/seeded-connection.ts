import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';
import type { PostgresDatabase } from '#src/platform/services/database/database.ts';
import { SeededFoundingWorkspace } from '#src/workspaces/__tests__/support/seeded-founding-workspace.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { workspaceTable } from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

type ConnectionValues = typeof connectionTable.$inferInsert;

/** A connection's row in a test database, with the workspace it belongs to: the founding one unless another is named. A workspace that isn't stored yet is stored first. Answers the connection's id. */
export class SeededConnection {
  static async in(
    database: PostgresDatabase,
    row: Omit<ConnectionValues, 'workspaceId'> & { workspaceId?: string },
  ): Promise<string> {
    const workspaceId = row.workspaceId ?? foundingWorkspaceId;
    await (workspaceId === foundingWorkspaceId
      ? SeededFoundingWorkspace.in(database)
      : database.system
          .insert(workspaceTable)
          .values({ id: workspaceId, name: 'Another workspace' })
          .onConflictDoNothing());

    const id = row.id ?? crypto.randomUUID();
    await database.system
      .insert(connectionTable)
      .values({ ...row, id, workspaceId });
    return id;
  }
}
