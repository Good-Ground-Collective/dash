import type { Priority } from '@dash/integrations-core';
import { and, eq, sql } from 'drizzle-orm';

import type { SeenPriorityValue } from '#src/objectives/contracts/field-mapping.ts';
import { FieldMappingScopes } from '#src/objectives/definitions/field-mapping-scopes/field-mapping-scopes.ts';
import { FieldMappingScopeRows } from '#src/objectives/repositories/field-mappings/field-mapping-scope-rows.ts';
import { objectiveTicketTable } from '#src/objectives/repositories/objective-records/objective-records-table.ts';
import type { Transaction } from '#src/platform/services/database/database.ts';

/** Moves the stored tickets that carry a priority value to the priority it now stands for. */
export class FieldMappingRestaging {
  /** Re-stages the space's tickets whose value was read from the value's field. */
  static async restage(
    props: SeenPriorityValue & {
      transaction: Transaction;
      connectionId: string;
      priority: Priority | null;
    },
  ): Promise<void> {
    const scope = FieldMappingScopes.canonical(props.scopeNodeId);
    await props.transaction
      .update(objectiveTicketTable)
      .set({ priority: props.priority })
      .where(
        and(
          eq(objectiveTicketTable.connectionId, props.connectionId),
          eq(objectiveTicketTable.priorityRaw, props.rawValue),
          eq(objectiveTicketTable.priorityFieldId, props.fieldId),
          sql`lower(${FieldMappingScopeRows.ticketSpaceKey()}) = ${scope}`,
        ),
      );
  }
}
