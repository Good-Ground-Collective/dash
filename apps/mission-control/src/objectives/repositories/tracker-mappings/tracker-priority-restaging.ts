import { and, eq, inArray, isNotNull, type SQL, sql } from 'drizzle-orm';

import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';
import { connectionJiraCredentialTable } from '#src/connections/repositories/jira-sites/jira-sites-table.ts';
import {
  type TrackerScope,
  TrackerScopes,
} from '#src/objectives/definitions/tracker-scopes/tracker-scopes.ts';
import { FieldMappingScopeRows } from '#src/objectives/repositories/field-mappings/field-mapping-scope-rows.ts';
import { objectiveTicketTable } from '#src/objectives/repositories/objective-records/objective-records-table.ts';
import {
  trackerMappingPriorityValueTable,
  trackerMappingTable,
} from '#src/objectives/repositories/tracker-mappings/tracker-mappings-table.ts';
import type { Transaction } from '#src/platform/services/database/database.ts';

/**
 * Moves a mapping's stored tickets to the priority its rows now give the raw value each was read
 * with, without reading the tracker again.
 */
export class TrackerPriorityRestaging {
  /**
   * Re-stages every ticket of the mapping's scope, on any of the workspace's connections, whose
   * value was read from the chosen priority field. Nothing moves while no field is chosen, since
   * the rows do not apply then. Answers the connections that hold a re-staged ticket.
   */
  static async restage(props: {
    transaction: Transaction;
    mappingId: string;
  }): Promise<string[]> {
    const { transaction, mappingId } = props;
    const [mapping] = await transaction
      .select()
      .from(trackerMappingTable)
      .where(eq(trackerMappingTable.id, mappingId));
    const scope = TrackerScopes.parse(mapping?.scopeKey ?? '');
    if (mapping === undefined || mapping.priorityField === null || !scope) {
      return [];
    }

    const rows = trackerMappingPriorityValueTable;
    const restaged = await transaction
      .update(objectiveTicketTable)
      .set({
        priority: sql`(
          select ${rows.priority} from ${rows}
          where ${rows.mappingId} = ${mappingId}
            and ${rows.value} = ${objectiveTicketTable.priorityRaw}
        )`,
      })
      .where(
        and(
          isNotNull(objectiveTicketTable.priorityRaw),
          eq(objectiveTicketTable.priorityFieldId, mapping.priorityField),
          inArray(
            objectiveTicketTable.connectionId,
            transaction
              .select({ id: connectionTable.id })
              .from(connectionTable)
              .where(
                and(
                  eq(connectionTable.workspaceId, mapping.workspaceId),
                  eq(connectionTable.provider, mapping.provider),
                ),
              ),
          ),
          TrackerPriorityRestaging.inScope(scope),
        ),
      )
      .returning({ connectionId: objectiveTicketTable.connectionId });
    return [...new Set(restaged.map(({ connectionId }) => connectionId))];
  }

  private static inScope(scope: TrackerScope): SQL | undefined {
    const name = scope.provider === 'github' ? scope.login : scope.spaceKey;
    const isNamed = sql`lower(${FieldMappingScopeRows.ticketScope()}) = ${name.toLowerCase()}`;
    if (scope.provider === 'github') {
      return isNamed;
    }
    const credential = connectionJiraCredentialTable;
    return and(
      isNamed,
      sql`lower(coalesce(
        (select ${credential.site} from ${credential}
          where ${credential.connectionId} = ${objectiveTicketTable.connectionId}),
        substring(${objectiveTicketTable.url} from '^https://([^/]+)/browse/')
      )) = ${scope.site}`,
    );
  }
}
