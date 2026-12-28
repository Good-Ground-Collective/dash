import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import { serviceProfileTable } from '#src/auth/repositories/service-principals/service-principals-table.ts';
import type { PostgresDatabase } from '#src/platform/services/database/database.ts';
import { researchThreadTable } from '#src/tasks/repositories/research-threads/research-threads-table.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { workspaceTable } from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

/** A workspace with a bench of its own, which the rows seeded for that workspace belong to. */
export interface RequestScopedOwner {
  readonly workspaceId: string;
  /** The bench's principal, which is also the person who owns it. */
  readonly bench: string;
  /** The id the workspace's seeded rows take. */
  readonly row: string;
}

/** The founding workspace and another one, so a fixture can tell their rows apart. */
export class RequestScopedOwners {
  static readonly OWN: RequestScopedOwner = {
    workspaceId: foundingWorkspaceId,
    bench: '40000000-0000-4000-8000-000000000001',
    row: '70000000-0000-4000-8000-000000000001',
  };

  static readonly OTHER: RequestScopedOwner = {
    workspaceId: '30000000-0000-4000-8000-000000000001',
    bench: '40000000-0000-4000-8000-000000000002',
    row: '70000000-0000-4000-8000-000000000002',
  };

  /** Empties what an earlier test seeded and writes both owners. */
  static async seed(database: PostgresDatabase): Promise<void> {
    const system = database.system;
    for (const table of [researchThreadTable, serviceProfileTable, userTable]) {
      await system.delete(table);
    }

    for (const owner of [RequestScopedOwners.OWN, RequestScopedOwners.OTHER]) {
      await system
        .insert(workspaceTable)
        .values({ id: owner.workspaceId, name: owner.workspaceId })
        .onConflictDoNothing();
      await system.insert(userTable).values({
        id: owner.bench,
        name: owner.bench,
        email: `${owner.bench}@example.com`,
      });
      await system.insert(serviceProfileTable).values({
        principalId: owner.bench,
        ownerUserId: owner.bench,
        workspaceId: owner.workspaceId,
        benchId: owner.bench,
        description: 'A bench',
      });
    }
  }
}
