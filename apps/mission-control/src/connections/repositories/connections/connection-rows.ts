import type { Installation, Repository } from '@dash/integrations-core';
import { asc, eq, inArray } from 'drizzle-orm';

import type { OwnedConnection } from '#src/connections/contracts/connections.ts';
import { InstallationInOtherWorkspaceError } from '#src/connections/errors.ts';
import {
  connectionRepositoryTable,
  connectionTable,
} from '#src/connections/repositories/connections/connections-table.ts';
import type { Database } from '#src/platform/services/database/database.ts';

type ConnectionRow = typeof connectionTable.$inferSelect;
type RepositoryRow = typeof connectionRepositoryTable.$inferSelect;
type Transaction = Parameters<Parameters<Database['orm']['transaction']>[0]>[0];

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

  /** Inserts the installation's row, or refreshes it when `workspaceId` already holds it. The update is limited to that workspace, so two workspaces installing at once can't both take it. */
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

    const [row] = await props.transaction
      .insert(connectionTable)
      .values({
        ...columns,
        workspaceId: props.workspaceId,
        provider: props.provider,
        kind: 'owned',
        installationId: installation.externalId,
        connectedBy: props.connectedBy,
      })
      .onConflictDoUpdate({
        target: [connectionTable.provider, connectionTable.installationId],
        set: columns,
        setWhere: eq(connectionTable.workspaceId, props.workspaceId),
      })
      .returning();
    if (row === undefined) {
      throw new InstallationInOtherWorkspaceError({
        installationId: installation.externalId,
      });
    }
    return row;
  }

  static async repositoriesOf(props: {
    orm: Database['orm'];
    connectionIds: readonly string[];
  }): Promise<RepositoryRow[]> {
    if (props.connectionIds.length === 0) {
      return [];
    }
    return props.orm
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
