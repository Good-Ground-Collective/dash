import type { FieldMappingOwner } from '#src/objectives/contracts/field-mapping.ts';
import { and, asc, eq, inArray, isNotNull, sql } from 'drizzle-orm';
import { z } from 'zod';

import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';
import type {
  FieldChoice,
  FieldMapping,
  FieldMappingChange,
  FieldMappingTarget,
  PriorityOverride,
  SeenPriorityValue,
} from '#src/objectives/contracts/field-mapping.ts';
import { FieldMappingScopes } from '#src/objectives/definitions/field-mapping-scopes/field-mapping-scopes.ts';
import { PriorityDefaults } from '#src/objectives/definitions/priority-defaults/priority-defaults.ts';
import { FieldMappingValueOverride } from '#src/objectives/repositories/field-mappings/field-mapping-value-override.ts';
import { FieldMappingScopeRows } from '#src/objectives/repositories/field-mappings/field-mapping-scope-rows.ts';
import {
  trackerFieldChoiceTable,
  trackerPriorityValueTable,
} from '#src/objectives/repositories/field-mappings/field-mappings-table.ts';
import { objectiveSyncTable } from '#src/objectives/repositories/objective-records/objective-records-table.ts';
import type {
  Database,
  Transaction,
} from '#src/platform/services/database/database.ts';

/**
 * The priority and due date mapping of each scope a person can map. Every write answers the
 * workspace of the connection it changed, or `null`, changing nothing, when the scope or value
 * it names is not one of that person's in that workspace.
 */
export interface FieldMappingRepository {
  /**
   * Remembers the priority values a read met, with what the default rule gives each. A value
   * already known keeps what its owner chose. Inside `transaction` when one is given.
   */
  recordSeen(props: {
    connectionId: string;
    values: readonly SeenPriorityValue[];
    transaction?: Transaction | undefined;
  }): Promise<void>;
  /** The fields the connection's owner chose, read inside `transaction` when one is given. */
  choicesOf(props: {
    connectionId: string;
    transaction?: Transaction | undefined;
  }): Promise<FieldChoice[]>;
  /**
   * The priorities the connection's owner chose for values, read inside `transaction` when one
   * is given.
   */
  overridesOf(props: {
    connectionId: string;
    transaction?: Transaction | undefined;
  }): Promise<PriorityOverride[]>;
  /** The mapping of every GitHub organization and Jira space of the person's in the workspace. */
  listFor(props: FieldMappingOwner): Promise<FieldMapping[]>;
  setChoice(
    props: Extract<FieldMappingChange, { setting: 'field' }> &
      FieldMappingOwner,
  ): Promise<{ workspaceId: string } | null>;
  /** Also re-stages the stored tickets read with the value. So does `reset` of a value. */
  setValue(
    props: Extract<FieldMappingChange, { setting: 'value' }> &
      FieldMappingOwner,
  ): Promise<{ workspaceId: string } | null>;
  /** Clears a field choice, or the priority chosen for a value. */
  reset(
    props: FieldMappingTarget & FieldMappingOwner,
  ): Promise<{ workspaceId: string } | null>;
}

const drizzleFieldMappingRepositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

export class DrizzleFieldMappingRepository implements FieldMappingRepository {
  private readonly database: Database;

  constructor(props: z.input<typeof drizzleFieldMappingRepositoryPropsSchema>) {
    this.database =
      drizzleFieldMappingRepositoryPropsSchema.parse(props).database;
  }

  async recordSeen(props: {
    connectionId: string;
    values: readonly SeenPriorityValue[];
    transaction?: Transaction | undefined;
  }): Promise<void> {
    const distinct = new Map(
      props.values.map((value) => {
        const scopeNodeId = FieldMappingScopes.canonical(value.scopeNodeId);
        const { fieldId, rawValue } = value;
        return [
          JSON.stringify([scopeNodeId, fieldId, rawValue]),
          {
            connectionId: props.connectionId,
            scopeNodeId,
            fieldId,
            rawValue,
            defaultPriority: PriorityDefaults.of(rawValue),
          },
        ];
      }),
    );
    if (distinct.size === 0) {
      return;
    }
    await (props.transaction ?? this.database.orm)
      .insert(trackerPriorityValueTable)
      .values([...distinct.values()])
      .onConflictDoUpdate({
        target: [
          trackerPriorityValueTable.connectionId,
          trackerPriorityValueTable.scopeNodeId,
          trackerPriorityValueTable.fieldId,
          trackerPriorityValueTable.rawValue,
        ],
        set: { defaultPriority: sql`excluded.default_priority` },
      });
  }

  async choicesOf(props: {
    connectionId: string;
    transaction?: Transaction | undefined;
  }): Promise<FieldChoice[]> {
    const rows = await (props.transaction ?? this.database.orm)
      .select()
      .from(trackerFieldChoiceTable)
      .where(eq(trackerFieldChoiceTable.connectionId, props.connectionId));
    return rows.map(({ scopeNodeId, kind, fieldId, fieldName }) => ({
      scopeNodeId,
      kind,
      field: { id: fieldId, name: fieldName },
    }));
  }

  async overridesOf(props: {
    connectionId: string;
    transaction?: Transaction | undefined;
  }): Promise<PriorityOverride[]> {
    const rows = await (props.transaction ?? this.database.orm)
      .select()
      .from(trackerPriorityValueTable)
      .where(
        and(
          eq(trackerPriorityValueTable.connectionId, props.connectionId),
          isNotNull(trackerPriorityValueTable.overridePriority),
        ),
      );
    return rows.flatMap(
      ({ scopeNodeId, fieldId, rawValue, overridePriority }) =>
        overridePriority === null
          ? []
          : [{ scopeNodeId, fieldId, rawValue, priority: overridePriority }],
    );
  }

  async listFor(props: FieldMappingOwner): Promise<FieldMapping[]> {
    const scopes = await FieldMappingScopeRows.of({
      executor: this.database.orm,
      userId: props.userId,
      workspaceId: props.workspaceId,
    });
    const connectionIds = scopes.map(({ connectionId }) => connectionId);
    const choices = await this.database.orm
      .select()
      .from(trackerFieldChoiceTable)
      .where(inArray(trackerFieldChoiceTable.connectionId, connectionIds));
    const values = await this.database.orm
      .select()
      .from(trackerPriorityValueTable)
      .where(inArray(trackerPriorityValueTable.connectionId, connectionIds))
      .orderBy(asc(trackerPriorityValueTable.rawValue));

    return scopes.map((scope) => {
      const inScope = (row: { connectionId: string; scopeNodeId: string }) =>
        row.connectionId === scope.connectionId &&
        FieldMappingScopes.isSame(row.scopeNodeId, scope.scopeNodeId);
      const chosen = (kind: 'priority' | 'due_date') => {
        const row = choices.find(
          (choice) => inScope(choice) && choice.kind === kind,
        );
        return row === undefined
          ? null
          : { id: row.fieldId, name: row.fieldName };
      };
      const priorityField = chosen('priority');

      return {
        ...scope,
        priorityField,
        dueDateField: chosen('due_date'),
        values: values
          .filter((row) => inScope(row) && row.fieldId === priorityField?.id)
          .map(({ rawValue, defaultPriority, overridePriority }) => ({
            rawValue,
            defaultPriority,
            overridePriority,
          })),
      };
    });
  }

  async setChoice(
    props: Extract<FieldMappingChange, { setting: 'field' }> &
      FieldMappingOwner,
  ): Promise<{ workspaceId: string } | null> {
    const { connectionId, kind, field } = props;
    return this.inScope(props, async (transaction, scopeNodeId) => {
      const chosen = { fieldId: field.id, fieldName: field.name };
      await transaction
        .insert(trackerFieldChoiceTable)
        .values({ connectionId, scopeNodeId, kind, ...chosen })
        .onConflictDoUpdate({
          target: [
            trackerFieldChoiceTable.connectionId,
            trackerFieldChoiceTable.scopeNodeId,
            trackerFieldChoiceTable.kind,
          ],
          set: chosen,
        });
      return true;
    });
  }

  async setValue(
    props: Extract<FieldMappingChange, { setting: 'value' }> &
      FieldMappingOwner,
  ): Promise<{ workspaceId: string } | null> {
    return this.inScope(props, async (transaction, scopeNodeId) =>
      FieldMappingValueOverride.set({ ...props, transaction, scopeNodeId }),
    );
  }

  async reset(
    props: FieldMappingTarget & FieldMappingOwner,
  ): Promise<{ workspaceId: string } | null> {
    return this.inScope(props, async (transaction, scopeNodeId) => {
      if (props.setting === 'value') {
        return FieldMappingValueOverride.set({
          ...props,
          transaction,
          scopeNodeId,
          priority: null,
        });
      }
      await transaction
        .delete(trackerFieldChoiceTable)
        .where(
          and(
            eq(trackerFieldChoiceTable.connectionId, props.connectionId),
            eq(trackerFieldChoiceTable.scopeNodeId, scopeNodeId),
            eq(trackerFieldChoiceTable.kind, props.kind),
          ),
        );
      return true;
    });
  }

  /**
   * Runs `change` in one transaction on the person's scope, spelled as the scope is listed. The
   * connection's stored read is locked first, so a read in flight finishes storing, and only once
   * the connection is known to be the person's, so nobody else can hold up its reads.
   */
  private async inScope(
    target: FieldMappingOwner & { connectionId: string; scopeNodeId: string },
    change: (transaction: Transaction, scopeNodeId: string) => Promise<boolean>,
  ): Promise<{ workspaceId: string } | null> {
    return this.database.orm.transaction(async (transaction) => {
      const owned = await this.lockOwned({ transaction, ...target });
      if (owned === null) {
        return null;
      }
      const scopes = await FieldMappingScopeRows.of({
        executor: transaction,
        userId: target.userId,
        workspaceId: target.workspaceId,
      });
      const scope = scopes.find(
        (row) =>
          row.connectionId === target.connectionId &&
          FieldMappingScopes.isSame(row.scopeNodeId, target.scopeNodeId),
      );
      const changed =
        scope !== undefined && (await change(transaction, scope.scopeNodeId));
      return changed ? owned : null;
    });
  }

  /**
   * The connection's workspace, or `null` when the connection is not the person's in the workspace. One with no stored read yet has no row to lock
   * and can still be mapped, since its followed Projects are known before any read.
   */
  private async lockOwned(
    props: FieldMappingOwner & {
      transaction: Transaction;
      connectionId: string;
    },
  ): Promise<{ workspaceId: string } | null> {
    const { transaction, connectionId, userId, workspaceId } = props;
    const [owned] = await transaction
      .select({ workspaceId: connectionTable.workspaceId })
      .from(connectionTable)
      .where(
        and(
          eq(connectionTable.id, connectionId),
          eq(connectionTable.connectedBy, userId),
          eq(connectionTable.workspaceId, workspaceId),
        ),
      );
    if (owned === undefined) {
      return null;
    }

    await transaction
      .select({ connectionId: objectiveSyncTable.connectionId })
      .from(objectiveSyncTable)
      .where(eq(objectiveSyncTable.connectionId, connectionId))
      .for('update');
    return owned;
  }
}
