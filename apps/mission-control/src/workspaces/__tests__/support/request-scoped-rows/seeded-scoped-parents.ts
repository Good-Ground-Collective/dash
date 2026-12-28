import { inArray } from 'drizzle-orm';

import { SeededConnection } from '#src/connections/__tests__/support/workspaces/seeded-connection.ts';
import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';
import { trackerMappingTable } from '#src/objectives/repositories/tracker-mappings/tracker-mappings-table.ts';
import type { PostgresDatabase } from '#src/platform/services/database/database.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

/** What one workspace's scoped rows name or hang from. */
export interface ScopedParents {
  readonly workspaceId: string;
  readonly connectionId: string;
  readonly mappingId: string;
}

/** The founding workspace and another one, each with a connection and a tracker mapping. */
export class SeededScopedParents {
  static readonly OWN: ScopedParents = {
    workspaceId: foundingWorkspaceId,
    connectionId: '40000000-0000-4000-8000-000000000001',
    mappingId: '40000000-0000-4000-8000-0000000000a1',
  };

  static readonly OTHER: ScopedParents = {
    workspaceId: '30000000-0000-4000-8000-000000000001',
    connectionId: '40000000-0000-4000-8000-000000000002',
    mappingId: '40000000-0000-4000-8000-0000000000a2',
  };

  /** Stores both workspaces' parents afresh, which also deletes the rows under them. */
  static async seed(database: PostgresDatabase): Promise<void> {
    const both = [SeededScopedParents.OWN, SeededScopedParents.OTHER];
    await database.system.delete(connectionTable).where(
      inArray(
        connectionTable.id,
        both.map(({ connectionId }) => connectionId),
      ),
    );
    await database.system.delete(trackerMappingTable).where(
      inArray(
        trackerMappingTable.id,
        both.map(({ mappingId }) => mappingId),
      ),
    );

    for (const [index, parents] of both.entries()) {
      const installationId = String(index + 1);
      await SeededConnection.in(database, {
        id: parents.connectionId,
        workspaceId: parents.workspaceId,
        provider: 'github',
        kind: 'owned',
        installationId,
        accountExternalId: installationId,
        accountLogin: `account-${installationId}`,
        accountKind: 'organization',
        accountUrl: 'https://github.com/acme',
        settingsUrl: 'https://github.com/settings/installations',
        repositorySelection: 'all',
      });
      await database.system.insert(trackerMappingTable).values({
        id: parents.mappingId,
        workspaceId: parents.workspaceId,
        provider: 'github',
        scopeKey: 'github:acme',
      });
    }
  }
}
