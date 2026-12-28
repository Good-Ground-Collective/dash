import type { SeenPriorityValue } from '#src/objectives/contracts/field-mapping.ts';
import { FieldMappingScopes } from '#src/objectives/definitions/field-mapping-scopes/field-mapping-scopes.ts';
import {
  type FieldMappingConnection,
  FieldMappingScopeKeys,
} from '#src/objectives/repositories/field-mappings/field-mapping-scope-keys.ts';
import type { TrackerMappingRepository } from '#src/objectives/repositories/tracker-mappings/tracker-mapping-repository.ts';
import type { Transaction } from '#src/platform/services/database/database.ts';

/** Records the priority values a connection's read met in each scope's mapping. */
export class FieldMappingSeenValues {
  /**
   * Only values of the field a scope reads are recorded, so a read that began before the field
   * changed adds nothing.
   */
  static async record(props: {
    mappings: TrackerMappingRepository;
    connectionId: string;
    values: readonly SeenPriorityValue[];
    transaction: Transaction;
  }): Promise<void> {
    if (props.values.length === 0) {
      return;
    }
    const connection = await FieldMappingScopeKeys.connectionOf({
      executor: props.transaction,
      connectionId: props.connectionId,
    });
    if (connection === null) {
      return;
    }

    const byKey = FieldMappingSeenValues.byScopeKey({
      connection,
      values: props.values,
    });
    for (const [scopeKey, values] of byKey) {
      await FieldMappingSeenValues.recordInScope({
        ...props,
        connection,
        scopeKey,
        values,
      });
    }
  }

  private static async recordInScope(props: {
    mappings: TrackerMappingRepository;
    connection: FieldMappingConnection;
    scopeKey: string;
    values: readonly SeenPriorityValue[];
    transaction: Transaction;
  }): Promise<void> {
    const { mappings, scopeKey, transaction } = props;
    const { workspaceId } = props.connection;
    const provider = FieldMappingScopes.isJiraSpace(props.connection.provider)
      ? 'jira'
      : 'github';
    const { id } = await mappings.findOrCreate({
      workspaceId,
      provider,
      scopeKey,
      transaction,
    });
    const held = await mappings.fieldMappings({ workspaceId, transaction });
    const chosen = held.find((mapping) => mapping.id === id)?.priorityField;

    const read = FieldMappingScopes.priorityFieldRead({
      provider,
      chosen: chosen?.id ?? null,
    });
    const counts = new Map<string, number>();
    for (const { fieldId, rawValue } of props.values) {
      if (fieldId === read) {
        counts.set(rawValue, (counts.get(rawValue) ?? 0) + 1);
      }
    }
    await mappings.recordSeen({
      workspaceId,
      mappingId: id,
      values: [...counts].map(([value, ticketCount]) => ({
        kind: 'priority',
        value,
        ticketCount,
      })),
      transaction,
    });
  }

  private static byScopeKey(props: {
    connection: FieldMappingConnection;
    values: readonly SeenPriorityValue[];
  }): [string, SeenPriorityValue[]][] {
    const byKey = new Map<string, SeenPriorityValue[]>();
    for (const value of props.values) {
      const key = FieldMappingScopeKeys.keyOf({ ...props, ...value });
      if (key !== null) {
        byKey.set(key, [...(byKey.get(key) ?? []), value]);
      }
    }
    return [...byKey].toSorted(([left], [right]) => left.localeCompare(right));
  }
}
