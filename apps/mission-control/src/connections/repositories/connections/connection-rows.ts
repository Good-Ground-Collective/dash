import type { Installation, Repository } from '@dash/integrations-core';
import { and, asc, eq, inArray } from 'drizzle-orm';

import type { OwnedConnection } from '#src/connections/contracts/connections.ts';
import { InstallationInOtherWorkspaceError } from '#src/connections/errors.ts';
import {
  connectionRepositoryTable,
  connectionTable,
} from '#src/connections/repositories/connections/connections-table.ts';
import type {
  DatabaseExecutor,
  Transaction,
} from '#src/platform/services/database/database.ts';

type ConnectionRow = typeof connectionTable.$inferSelect;
type RepositoryRow = typeof connectionRepositoryTable.$inferSelect;

/** Stored connection rows: read back as connections, and an installation's row and repositories written. */
export class ConnectionRows {
  static owned(props: {
    row: ConnectionRow;
    repositories: readonly RepositoryRow[];
  }): OwnedConnection {
    const { row } = props;
    return {
      id: row.id,
      provider: row.provider,
      kind: 'owned',
      installationId: row.installationId ?? '',
      account: {
        provider: row.provider,
        externalId: row.accountExternalId,
        url: row.accountUrl,
        login: row.accountLogin,
        kind: row.accountKind,
      },
      repositorySelection: row.repositorySelection ?? 'selected',
      repositories: props.repositories.map((repository) => ({
        provider: row.provider,
        externalId: repository.externalId,
        url: repository.url,
        fullName: repository.fullName,
        defaultBranch: repository.defaultBranch,
        archived: repository.archived,
      })),
      suspended: row.suspended,
      settingsUrl: row.settingsUrl ?? row.accountUrl,
      connectedAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  /**
   * Inserts the installation's row, or refreshes it when `workspaceId` already holds it. Two
   * statements rather than one upsert: row-level security rejects an upsert that conflicts with
   * another workspace's row, while an ignored insert lets the refresh find nothing to change.
   */
  static async upsertOwned(props: {
    transaction: Transaction;
    provider: string;
    workspaceId: string;
    connectedBy: string;
    installation: Installation;
  }): Promise<ConnectionRow> {
    const { installation } = props;
    const columns = {
      accountExternalId: installation.account.externalId,
      accountLogin: installation.account.login,
      accountKind: installation.account.kind,
      accountUrl: installation.account.url,
      settingsUrl: installation.url,
      repositorySelection: installation.repositorySelection,
      suspended: installation.suspended,
      updatedAt: new Date(),
    };

    const [inserted] = await props.transaction
      .insert(connectionTable)
      .values({
        ...columns,
        workspaceId: props.workspaceId,
        provider: props.provider,
        kind: 'owned',
        installationId: installation.externalId,
        connectedBy: props.connectedBy,
      })
      .onConflictDoNothing({
        target: [connectionTable.provider, connectionTable.installationId],
      })
      .returning();
    if (inserted !== undefined) {
      return inserted;
    }

    const [refreshed] = await props.transaction
      .update(connectionTable)
      .set(columns)
      .where(
        and(
          eq(connectionTable.provider, props.provider),
          eq(connectionTable.installationId, installation.externalId),
          eq(connectionTable.workspaceId, props.workspaceId),
        ),
      )
      .returning();
    if (refreshed === undefined) {
      throw new InstallationInOtherWorkspaceError({
        installationId: installation.externalId,
      });
    }
    return refreshed;
  }

  static async repositoriesOf(props: {
    executor: DatabaseExecutor;
    connectionIds: readonly string[];
  }): Promise<RepositoryRow[]> {
    if (props.connectionIds.length === 0) {
      return [];
    }
    return props.executor
      .select()
      .from(connectionRepositoryTable)
      .where(
        inArray(connectionRepositoryTable.connectionId, [
          ...props.connectionIds,
        ]),
      )
      .orderBy(asc(connectionRepositoryTable.fullName));
  }

  static async replaceRepositories(props: {
    transaction: Transaction;
    connectionId: string;
    repositories: readonly Repository[];
  }): Promise<RepositoryRow[]> {
    const { transaction, connectionId } = props;
    await transaction
      .delete(connectionRepositoryTable)
      .where(eq(connectionRepositoryTable.connectionId, connectionId));
    if (props.repositories.length === 0) {
      return [];
    }
    return transaction
      .insert(connectionRepositoryTable)
      .values(
        props.repositories.map((repository) => ({
          connectionId,
          externalId: repository.externalId,
          fullName: repository.fullName,
          url: repository.url,
          defaultBranch: repository.defaultBranch,
          archived: repository.archived,
        })),
      )
      .returning();
  }
}
