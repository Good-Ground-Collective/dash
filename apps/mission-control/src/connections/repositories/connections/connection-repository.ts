import type { Installation } from '@dash/integrations-core';
import { and, asc, eq, inArray } from 'drizzle-orm';

import type { OwnedConnection } from '#src/connections/contracts/connections.ts';
import { ConnectionRows } from '#src/connections/repositories/connections/connection-rows.ts';
import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';
import type { Database } from '#src/platform/services/database/database.ts';

/** The connection recorded for an installation, and the workspace it belongs to. */
export interface InstallationConnection {
  connectionId: string;
  workspaceId: string;
}

export interface ConnectionRepository {
  /** Creates or refreshes `workspaceId`'s connection for `installation`, replacing its repositories. Throws `InstallationInOtherWorkspaceError`, changing nothing, when another workspace has the installation. */
  saveOwned(props: {
    provider: string;
    workspaceId: string;
    connectedBy: string;
    installation: Installation;
  }): Promise<OwnedConnection>;
  listOwned(props: {
    provider: string;
    workspaceId: string;
  }): Promise<OwnedConnection[]>;
  /** The workspace's owned connection with that id, or null when it has none. */
  findOwnedBy(props: {
    connectionId: string;
    workspaceId: string;
  }): Promise<OwnedConnection | null>;
  /** Whether Dash can read the provider for the workspace through any connection, owned or guest. A suspended installation doesn't count. */
  exists(props: { provider: string; workspaceId: string }): Promise<boolean>;
  /** Whether Dash has a connection for this installation of the provider's app. */
  hasInstallation(props: {
    provider: string;
    installationId: string;
  }): Promise<boolean>;
  /** The owned connection for each of `installationIds` that Dash has recorded, in whichever workspace. */
  connectionsForInstallations(props: {
    provider: string;
    installationIds: readonly string[];
  }): Promise<ReadonlyMap<string, InstallationConnection>>;
  /** Updates the recorded connection from a fresh read of its installation. False when none is recorded. */
  refreshOwned(props: {
    provider: string;
    installation: Installation;
  }): Promise<boolean>;
  setSuspended(props: {
    provider: string;
    installationId: string;
    suspended: boolean;
  }): Promise<void>;
  /** Moves a connection still recorded as suspended to the back of `listSuspended`. */
  touchSuspended(props: {
    provider: string;
    installationId: string;
  }): Promise<void>;
  /** Suspended owned connections of `providers`, least recently updated first. */
  listSuspended(props: {
    providers: readonly string[];
    limit: number;
  }): Promise<{ provider: string; installationId: string }[]>;
  /** Deletes the connection for an installation that was uninstalled, and with it everything read through it. */
  removeInstallation(props: {
    provider: string;
    installationId: string;
  }): Promise<void>;
}

export class DrizzleConnectionRepository implements ConnectionRepository {
  private readonly database: Database;

  constructor(props: { database: Database }) {
    this.database = props.database;
  }

  async saveOwned(props: {
    provider: string;
    workspaceId: string;
    connectedBy: string;
    installation: Installation;
  }): Promise<OwnedConnection> {
    return this.database.inWorkspace(props.workspaceId, async (transaction) => {
      const row = await ConnectionRows.upsertOwned({ ...props, transaction });
      const repositories = await ConnectionRows.replaceRepositories({
        transaction,
        connectionId: row.id,
        repositories: props.installation.repositories,
      });
      return ConnectionRows.owned({ row, repositories });
    });
  }

  async refreshOwned(props: {
    provider: string;
    installation: Installation;
  }): Promise<boolean> {
    const { installation } = props;
    return this.database.system.transaction(async (transaction) => {
      const [row] = await transaction
        .update(connectionTable)
        .set({
          accountLogin: installation.account.login,
          accountUrl: installation.account.url,
          settingsUrl: installation.url,
          repositorySelection: installation.repositorySelection,
          suspended: installation.suspended,
          updatedAt: new Date(),
        })
        .where(
          this.installationIs({
            provider: props.provider,
            installationId: installation.externalId,
          }),
        )
        .returning({ id: connectionTable.id });
      if (row === undefined) {
        return false;
      }
      await ConnectionRows.replaceRepositories({
        transaction,
        connectionId: row.id,
        repositories: installation.repositories,
      });
      return true;
    });
  }

  async setSuspended(props: {
    provider: string;
    installationId: string;
    suspended: boolean;
  }): Promise<void> {
    await this.database.system
      .update(connectionTable)
      .set({ suspended: props.suspended, updatedAt: new Date() })
      .where(this.installationIs(props));
  }

  async touchSuspended(props: {
    provider: string;
    installationId: string;
  }): Promise<void> {
    await this.database.system
      .update(connectionTable)
      .set({ updatedAt: new Date() })
      .where(
        and(this.installationIs(props), eq(connectionTable.suspended, true)),
      );
  }

  async listSuspended(props: {
    providers: readonly string[];
    limit: number;
  }): Promise<{ provider: string; installationId: string }[]> {
    if (props.providers.length === 0) {
      return [];
    }
    const rows = await this.database.system
      .select({
        provider: connectionTable.provider,
        installationId: connectionTable.installationId,
      })
      .from(connectionTable)
      .where(
        and(
          inArray(connectionTable.provider, [...props.providers]),
          eq(connectionTable.kind, 'owned'),
          eq(connectionTable.suspended, true),
        ),
      )
      .orderBy(asc(connectionTable.updatedAt))
      .limit(props.limit);
    return rows.flatMap(({ provider, installationId }) =>
      installationId === null ? [] : [{ provider, installationId }],
    );
  }

  async removeInstallation(props: {
    provider: string;
    installationId: string;
  }): Promise<void> {
    await this.database.system
      .delete(connectionTable)
      .where(this.installationIs(props));
  }

  async listOwned(props: {
    provider: string;
    workspaceId: string;
  }): Promise<OwnedConnection[]> {
    return this.database.inWorkspace(props.workspaceId, async (tx) => {
      const rows = await tx
        .select()
        .from(connectionTable)
        .where(
          and(
            eq(connectionTable.workspaceId, props.workspaceId),
            eq(connectionTable.provider, props.provider),
            eq(connectionTable.kind, 'owned'),
          ),
        )
        .orderBy(asc(connectionTable.accountLogin), asc(connectionTable.id));
      const repositories = await ConnectionRows.repositoriesOf({
        executor: tx,
        connectionIds: rows.map((row) => row.id),
      });
      return rows.map((row) =>
        ConnectionRows.owned({
          row,
          repositories: repositories.filter(
            (repository) => repository.connectionId === row.id,
          ),
        }),
      );
    });
  }

  async findOwnedBy(props: {
    connectionId: string;
    workspaceId: string;
  }): Promise<OwnedConnection | null> {
    return this.database.inWorkspace(props.workspaceId, async (tx) => {
      const [row] = await tx
        .select()
        .from(connectionTable)
        .where(
          and(
            eq(connectionTable.id, props.connectionId),
            eq(connectionTable.kind, 'owned'),
            eq(connectionTable.workspaceId, props.workspaceId),
          ),
        );
      if (row === undefined) {
        return null;
      }
      const repositories = await ConnectionRows.repositoriesOf({
        executor: tx,
        connectionIds: [row.id],
      });
      return ConnectionRows.owned({ row, repositories });
    });
  }

  async exists(props: {
    provider: string;
    workspaceId: string;
  }): Promise<boolean> {
    const rows = await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .select({ id: connectionTable.id })
        .from(connectionTable)
        .where(
          and(
            eq(connectionTable.workspaceId, props.workspaceId),
            eq(connectionTable.provider, props.provider),
            eq(connectionTable.suspended, false),
          ),
        )
        .limit(1),
    );
    return rows.length > 0;
  }

  async hasInstallation(props: {
    provider: string;
    installationId: string;
  }): Promise<boolean> {
    const rows = await this.database.system
      .select({ id: connectionTable.id })
      .from(connectionTable)
      .where(
        and(
          eq(connectionTable.provider, props.provider),
          eq(connectionTable.installationId, props.installationId),
        ),
      )
      .limit(1);
    return rows.length > 0;
  }

  async connectionsForInstallations(props: {
    provider: string;
    installationIds: readonly string[];
  }): Promise<ReadonlyMap<string, InstallationConnection>> {
    if (props.installationIds.length === 0) {
      return new Map();
    }
    const rows = await this.database.system
      .select({
        connectionId: connectionTable.id,
        workspaceId: connectionTable.workspaceId,
        installationId: connectionTable.installationId,
      })
      .from(connectionTable)
      .where(
        and(
          eq(connectionTable.provider, props.provider),
          eq(connectionTable.kind, 'owned'),
          inArray(connectionTable.installationId, [...props.installationIds]),
        ),
      );
    return new Map(
      rows.flatMap(({ installationId, ...connection }) =>
        installationId === null ? [] : [[installationId, connection] as const],
      ),
    );
  }

  private installationIs(props: { provider: string; installationId: string }) {
    return and(
      eq(connectionTable.provider, props.provider),
      eq(connectionTable.kind, 'owned'),
      eq(connectionTable.installationId, props.installationId),
    );
  }
}
