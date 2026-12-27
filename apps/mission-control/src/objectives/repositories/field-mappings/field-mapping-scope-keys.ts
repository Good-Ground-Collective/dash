import { eq, sql } from 'drizzle-orm';

import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';
import { connectionJiraCredentialTable } from '#src/connections/repositories/jira-sites/jira-sites-table.ts';
import { FieldMappingScopes } from '#src/objectives/definitions/field-mapping-scopes/field-mapping-scopes.ts';
import { TrackerScopes } from '#src/objectives/definitions/tracker-scopes/tracker-scopes.ts';
import { objectiveTicketTable } from '#src/objectives/repositories/objective-records/objective-records-table.ts';
import type { TrackerFieldMapping } from '#src/objectives/repositories/tracker-mappings/tracker-field-repository.ts';
import type {
  Database,
  Transaction,
} from '#src/platform/services/database/database.ts';

/** What of a connection decides which of its workspace's mappings cover it. */
export interface FieldMappingConnection {
  workspaceId: string;
  provider: string;
  /** A Jira connection's site. Null for GitHub, and for a Jira site nothing names yet. */
  site: string | null;
}

/** Matches a connection's GitHub logins and Jira space keys to the workspace's scope keys. */
export class FieldMappingScopeKeys {
  /** The connection's site is its credential's, or else the host of a stored ticket. */
  static async connectionOf(props: {
    executor: Database['orm'] | Transaction;
    connectionId: string;
  }): Promise<FieldMappingConnection | null> {
    const [connection] = await props.executor
      .select({
        workspaceId: connectionTable.workspaceId,
        provider: connectionTable.provider,
        site: sql<
          string | null
        >`coalesce(${connectionJiraCredentialTable.site}, (
          select substring(${objectiveTicketTable.url} from '^https://([^/]+)/browse/')
          from ${objectiveTicketTable}
          where ${objectiveTicketTable.connectionId} = ${props.connectionId}
          limit 1
        ))`,
      })
      .from(connectionTable)
      .leftJoin(
        connectionJiraCredentialTable,
        eq(connectionJiraCredentialTable.connectionId, connectionTable.id),
      )
      .where(eq(connectionTable.id, props.connectionId));
    return connection ?? null;
  }

  /** The scope key of a GitHub login or a Jira space key, or null for a site not yet known. */
  static keyOf(props: {
    connection: FieldMappingConnection;
    scopeNodeId: string;
  }): string | null {
    const { provider, site } = props.connection;
    if (!FieldMappingScopes.isJiraSpace(provider)) {
      return TrackerScopes.github(props.scopeNodeId);
    }
    return site === null ? null : TrackerScopes.jira(site, props.scopeNodeId);
  }

  /** The mappings that cover the connection, each with the login or space key it is read by. */
  static covering(props: {
    connection: FieldMappingConnection;
    mappings: readonly TrackerFieldMapping[];
  }): (TrackerFieldMapping & { scopeNodeId: string })[] {
    return props.mappings.flatMap((mapping) => {
      const scope = TrackerScopes.parse(mapping.scopeKey);
      if (scope === null || scope.provider !== props.connection.provider) {
        return [];
      }
      const scopeNodeId =
        scope.provider === 'github' ? scope.login : scope.spaceKey;
      const key = FieldMappingScopeKeys.keyOf({
        connection: props.connection,
        scopeNodeId,
      });
      return key === scope.key ? [{ ...mapping, scopeNodeId }] : [];
    });
  }
}
