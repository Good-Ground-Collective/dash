import { and, eq, sql } from 'drizzle-orm';

import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';
import { connectionGithubProjectFollowTable } from '#src/connections/repositories/github-project-follows/github-project-follows-table.ts';
import { connectionJiraCredentialTable } from '#src/connections/repositories/jira-sites/jira-sites-table.ts';
import type { FieldMapping } from '#src/objectives/contracts/field-mapping.ts';
import { FieldMappingScopes } from '#src/objectives/definitions/field-mapping-scopes/field-mapping-scopes.ts';
import {
  objectiveInitiativeTable,
  objectivePlacementTable,
  objectiveTicketTable,
} from '#src/objectives/repositories/objective-records/objective-records-table.ts';
import type {
  Database,
  Transaction,
} from '#src/platform/services/database/database.ts';

/** One GitHub organization or Jira space a person can map, before its choices are read. */
export type FieldMappingScopeRow = Pick<
  FieldMapping,
  'connectionId' | 'provider' | 'scopeNodeId' | 'title' | 'account'
>;

/**
 * The scopes of a person's connections in one workspace: each login that owns a followed GitHub Project, and each
 * space key among the stored tickets of a Jira site.
 */
export class FieldMappingScopeRows {
  /** The space key in a stored ticket's address, null for a ticket that is not Jira's. */
  static ticketSpaceKey() {
    return sql<
      string | null
    >`substring(${objectiveTicketTable.url} from '/browse/([A-Za-z0-9_]+)-[0-9]+')`;
  }

  /**
   * A stored ticket's scope: its Jira space key, or the login that owns the first Project its
   * epic is placed in.
   */
  static ticketScope() {
    return sql<
      string | null
    >`coalesce(${FieldMappingScopeRows.ticketSpaceKey()}, (
      select substring(${objectiveInitiativeTable.url} from ${FieldMappingScopes.PROJECT_OWNER_PATTERN}::text)
      from ${objectivePlacementTable}
      inner join ${objectiveInitiativeTable}
        on ${objectiveInitiativeTable.connectionId} = ${objectivePlacementTable.connectionId}
        and ${objectiveInitiativeTable.nodeId} = ${objectivePlacementTable.initiativeNodeId}
      where ${objectivePlacementTable.connectionId} = ${objectiveTicketTable.connectionId}
        and ${objectivePlacementTable.epicNodeId} = ${objectiveTicketTable.epicNodeId}
      order by ${objectivePlacementTable.position}
      limit 1
    ))`;
  }

  static async of(props: {
    executor: Database['orm'] | Transaction;
    userId: string;
    workspaceId: string;
  }): Promise<FieldMappingScopeRow[]> {
    const rows = [
      ...(await FieldMappingScopeRows.organizations(props)),
      ...(await FieldMappingScopeRows.spaces(props)),
    ];
    return rows.toSorted(
      (left, right) =>
        left.provider.localeCompare(right.provider) ||
        left.account.localeCompare(right.account) ||
        left.scopeNodeId.localeCompare(right.scopeNodeId),
    );
  }

  private static async organizations(props: {
    executor: Database['orm'] | Transaction;
    userId: string;
    workspaceId: string;
  }): Promise<FieldMappingScopeRow[]> {
    const rows = await props.executor
      .selectDistinct({
        connectionId: connectionTable.id,
        provider: connectionTable.provider,
        account: connectionTable.accountLogin,
        owner: connectionGithubProjectFollowTable.owner,
      })
      .from(connectionGithubProjectFollowTable)
      .innerJoin(
        connectionTable,
        eq(connectionTable.id, connectionGithubProjectFollowTable.connectionId),
      )
      .where(
        and(
          eq(connectionTable.connectedBy, props.userId),
          eq(connectionTable.workspaceId, props.workspaceId),
        ),
      );
    return rows.map(({ owner, ...row }) => ({
      ...row,
      scopeNodeId: owner,
      title: owner,
    }));
  }

  private static async spaces(props: {
    executor: Database['orm'] | Transaction;
    userId: string;
    workspaceId: string;
  }): Promise<FieldMappingScopeRow[]> {
    const rows = await props.executor
      .selectDistinct({
        connectionId: connectionTable.id,
        provider: connectionTable.provider,
        account: connectionTable.accountLogin,
        site: connectionJiraCredentialTable.site,
        spaceKey: FieldMappingScopeRows.ticketSpaceKey(),
      })
      .from(objectiveTicketTable)
      .innerJoin(
        connectionTable,
        eq(connectionTable.id, objectiveTicketTable.connectionId),
      )
      .leftJoin(
        connectionJiraCredentialTable,
        eq(connectionJiraCredentialTable.connectionId, connectionTable.id),
      )
      .where(
        and(
          eq(connectionTable.connectedBy, props.userId),
          eq(connectionTable.workspaceId, props.workspaceId),
          eq(connectionTable.provider, 'jira'),
        ),
      );
    return rows.flatMap(({ spaceKey, site, ...row }) =>
      spaceKey === null
        ? []
        : [{ ...row, scopeNodeId: spaceKey, title: site ?? row.account }],
    );
  }
}
