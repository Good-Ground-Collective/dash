import { and, eq, sql } from 'drizzle-orm';

import type {
  PriorityOverride,
  SeenPriorityValue,
} from '#src/objectives/contracts/field-mapping.ts';
import { FieldMappingScopes } from '#src/objectives/definitions/field-mapping-scopes/field-mapping-scopes.ts';
import { PriorityDefaults } from '#src/objectives/definitions/priority-defaults/priority-defaults.ts';
import { FieldMappingRestaging } from '#src/objectives/repositories/field-mappings/field-mapping-restaging.ts';
import {
  trackerFieldChoiceTable,
  trackerPriorityValueTable,
} from '#src/objectives/repositories/field-mappings/field-mappings-table.ts';
import type { Transaction } from '#src/platform/services/database/database.ts';

/** The priority an owner chooses for one seen value, in place of the default rule's. */
export class FieldMappingValueOverride {
  /**
   * Stores the choice, or clears it when `priority` is null, and re-stages the tickets read
   * with the value. False, changing nothing, for a value never seen or one of a field the space
   * has not chosen for priority.
   */
  static async set(
    props: SeenPriorityValue & {
      transaction: Transaction;
      connectionId: string;
      priority: PriorityOverride['priority'] | null;
    },
  ): Promise<boolean> {
    if (!(await FieldMappingValueOverride.isOfChosenField(props))) {
      return false;
    }

    const changed = await props.transaction
      .update(trackerPriorityValueTable)
      .set({ overridePriority: props.priority })
      .where(
        and(
          eq(trackerPriorityValueTable.connectionId, props.connectionId),
          eq(
            trackerPriorityValueTable.scopeNodeId,
            FieldMappingScopes.canonical(props.scopeNodeId),
          ),
          eq(trackerPriorityValueTable.fieldId, props.fieldId),
          eq(trackerPriorityValueTable.rawValue, props.rawValue),
        ),
      )
      .returning({ rawValue: trackerPriorityValueTable.rawValue });
    if (changed.length === 0) {
      return false;
    }

    await FieldMappingRestaging.restage({
      ...props,
      priority: PriorityDefaults.chosenOr({
        rawValue: props.rawValue,
        choice: props.priority,
      }),
    });
    return true;
  }

  private static async isOfChosenField(
    props: SeenPriorityValue & {
      transaction: Transaction;
      connectionId: string;
    },
  ): Promise<boolean> {
    const scope = FieldMappingScopes.canonical(props.scopeNodeId);
    const [chosen] = await props.transaction
      .select({ fieldId: trackerFieldChoiceTable.fieldId })
      .from(trackerFieldChoiceTable)
      .where(
        and(
          eq(trackerFieldChoiceTable.connectionId, props.connectionId),
          sql`lower(${trackerFieldChoiceTable.scopeNodeId}) = ${scope}`,
          eq(trackerFieldChoiceTable.kind, 'priority'),
        ),
      );
    return chosen?.fieldId === props.fieldId;
  }
}
