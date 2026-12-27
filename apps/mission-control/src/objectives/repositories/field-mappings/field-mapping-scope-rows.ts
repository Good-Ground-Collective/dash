import { sql } from 'drizzle-orm';

import { FieldMappingScopes } from '#src/objectives/definitions/field-mapping-scopes/field-mapping-scopes.ts';
import {
  objectiveInitiativeTable,
  objectivePlacementTable,
  objectiveTicketTable,
} from '#src/objectives/repositories/objective-records/objective-records-table.ts';

/** The scope a stored ticket is mapped by, as SQL over its row. */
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
}
