import { and, asc, eq } from 'drizzle-orm';

import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';
import type { FieldMappingOwner } from '#src/objectives/contracts/field-mapping.ts';
import { FieldMappingScopes } from '#src/objectives/definitions/field-mapping-scopes/field-mapping-scopes.ts';
import {
  type FieldMappingConnection,
  FieldMappingScopeKeys,
} from '#src/objectives/repositories/field-mappings/field-mapping-scope-keys.ts';
import { FieldMappingScopeRows } from '#src/objectives/repositories/field-mappings/field-mapping-scope-rows.ts';
import { objectiveSyncTable } from '#src/objectives/repositories/objective-records/objective-records-table.ts';
import type {
  Database,
  Transaction,
} from '#src/platform/services/database/database.ts';

type ScopeTarget = FieldMappingOwner & {
  connectionId: string;
  scopeNodeId: string;
};

/** The workspace's mapping of one of a person's scopes, held against reads while it changes. */
export class FieldMappingScopeLock {
  /**
   * Runs `change` in one transaction on the workspace's mapping of the person's scope. The stored
   * reads of the workspace's connections are locked first, so a read in flight finishes storing,
   * and only once the connection is known to be the person's, so nobody else can hold up reads.
   * Null, running nothing, for a scope that is not the person's, and null when `change` answers
   * false.
   */
  static async run(
    props: { database: Database; target: ScopeTarget },
    change: (
      transaction: Transaction,
      scope: {
        workspaceId: string;
        provider: 'github' | 'jira';
        scopeKey: string;
      },
    ) => Promise<boolean>,
  ): Promise<{ workspaceId: string } | null> {
    const { target } = props;
    return props.database.orm.transaction(async (transaction) => {
      const connection = await FieldMappingScopeLock.lockOwned({
        transaction,
        ...target,
      });
      if (connection === null) {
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
      const scopeKey =
        scope === undefined
          ? null
          : FieldMappingScopeKeys.keyOf({ ...scope, connection });
      if (scopeKey === null) {
        return null;
      }

      const { workspaceId } = connection;
      const provider = FieldMappingScopes.isJiraSpace(connection.provider)
        ? 'jira'
        : 'github';
      const changed = await change(transaction, {
        workspaceId,
        provider,
        scopeKey,
      });
      return changed ? { workspaceId } : null;
    });
  }

  /**
   * The person's connection, or `null` when it is not theirs in the workspace. Locks the stored
   * read of each of the workspace's connections of its provider, in one order. One with no stored
   * read yet has no row to lock and can still be mapped, since its followed Projects are known
   * before any read.
   */
  private static async lockOwned(
    props: FieldMappingOwner & {
      transaction: Transaction;
      connectionId: string;
    },
  ): Promise<FieldMappingConnection | null> {
    const { transaction, connectionId, userId, workspaceId } = props;
    const [owned] = await transaction
      .select({ provider: connectionTable.provider })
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
      .innerJoin(
        connectionTable,
        eq(connectionTable.id, objectiveSyncTable.connectionId),
      )
      .where(
        and(
          eq(connectionTable.workspaceId, workspaceId),
          eq(connectionTable.provider, owned.provider),
        ),
      )
      .orderBy(asc(objectiveSyncTable.connectionId))
      .for('update', { of: objectiveSyncTable });
    return FieldMappingScopeKeys.connectionOf({
      executor: transaction,
      connectionId,
    });
  }
}
