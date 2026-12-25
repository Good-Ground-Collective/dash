import type { Installation, WebhookDelivery } from '@dash/integrations-core';

import type { OwnedConnection } from '#src/connections/contracts/connections.ts';
import { InstallationInOtherWorkspaceError } from '#src/connections/errors.ts';
import type { DispatchedDelivery } from '#src/connections/contracts/webhook-events.ts';
import type {
  ConnectionRepository,
  InstallationConnection,
} from '#src/connections/repositories/connections/connection-repository.ts';
import type {
  InstallRequest,
  InstallRequestRepository,
} from '#src/connections/repositories/install-requests/install-request-repository.ts';
import type {
  LinkedAccountRepository,
  StoredLinkedAccount,
} from '#src/connections/repositories/linked-accounts/linked-account-repository.ts';
import type { WebhookDeliveryRepository } from '#src/connections/repositories/webhook-deliveries/webhook-delivery-repository.ts';

export class InMemoryConnectionRepository implements ConnectionRepository {
  readonly owned = new Map<string, OwnedConnection>();
  /** The person who made each connection, by connection id. */
  readonly makers = new Map<string, string>();
  /** The workspace each connection belongs to, by connection id. */
  readonly workspaces = new Map<string, string>();

  async saveOwned(props: {
    provider: string;
    workspaceId: string;
    connectedBy: string;
    installation: Installation;
  }): Promise<OwnedConnection> {
    const key = `${props.provider}:${props.installation.externalId}`;
    const now = new Date().toISOString();
    const existing = this.owned.get(key);
    const { installation } = props;
    if (
      existing !== undefined &&
      this.workspaces.get(existing.id) !== props.workspaceId
    ) {
      throw new InstallationInOtherWorkspaceError({
        installationId: installation.externalId,
      });
    }
    const connection: OwnedConnection = {
      id: existing?.id ?? crypto.randomUUID(),
      provider: props.provider,
      kind: 'owned',
      installationId: installation.externalId,
      account: installation.account,
      repositorySelection: installation.repositorySelection,
      repositories: installation.repositories,
      suspended: installation.suspended,
      settingsUrl: installation.url,
      connectedAt: existing?.connectedAt ?? now,
      updatedAt: now,
    };
    this.owned.set(key, connection);
    if (existing === undefined) {
      this.makers.set(connection.id, props.connectedBy);
      this.workspaces.set(connection.id, props.workspaceId);
    }
    return connection;
  }

  async findOwnedBy(props: {
    connectionId: string;
    workspaceId: string;
  }): Promise<OwnedConnection | null> {
    return (
      this.in(props.workspaceId).find(
        (connection) => connection.id === props.connectionId,
      ) ?? null
    );
  }

  async listOwned(props: {
    provider: string;
    workspaceId: string;
  }): Promise<OwnedConnection[]> {
    return this.in(props.workspaceId).filter(
      (connection) => connection.provider === props.provider,
    );
  }

  async exists(props: {
    provider: string;
    workspaceId: string;
  }): Promise<boolean> {
    return this.in(props.workspaceId).some(
      (connection) =>
        connection.provider === props.provider && !connection.suspended,
    );
  }

  async hasInstallation(props: {
    provider: string;
    installationId: string;
  }): Promise<boolean> {
    return [...this.owned.values()].some(
      (connection) =>
        connection.provider === props.provider &&
        connection.installationId === props.installationId,
    );
  }

  async connectionIdsFor(props: {
    provider: string;
    installationIds: readonly string[];
  }): Promise<ReadonlyMap<string, InstallationConnection>> {
    return new Map(
      [...this.owned.values()]
        .filter(
          (connection) =>
            connection.provider === props.provider &&
            props.installationIds.includes(connection.installationId),
        )
        .map((connection) => [
          connection.installationId,
          {
            connectionId: connection.id,
            workspaceId: this.workspaces.get(connection.id) ?? '',
          },
        ]),
    );
  }

  async refreshOwned(props: {
    provider: string;
    installation: Installation;
  }): Promise<boolean> {
    const { installation } = props;
    const key = `${props.provider}:${installation.externalId}`;
    const existing = this.owned.get(key);
    if (existing === undefined) {
      return false;
    }
    this.owned.set(key, {
      ...existing,
      account: installation.account,
      repositorySelection: installation.repositorySelection,
      repositories: installation.repositories,
      suspended: installation.suspended,
      settingsUrl: installation.url,
      updatedAt: new Date().toISOString(),
    });
    return true;
  }

  async setSuspended(props: {
    provider: string;
    installationId: string;
    suspended: boolean;
  }): Promise<void> {
    const key = `${props.provider}:${props.installationId}`;
    const existing = this.owned.get(key);
    if (existing !== undefined) {
      this.owned.set(key, {
        ...existing,
        suspended: props.suspended,
        updatedAt: new Date().toISOString(),
      });
    }
  }

  async touchSuspended(props: {
    provider: string;
    installationId: string;
  }): Promise<void> {
    const key = `${props.provider}:${props.installationId}`;
    const existing = this.owned.get(key);
    if (existing?.suspended === true) {
      this.owned.set(key, { ...existing, updatedAt: new Date().toISOString() });
    }
  }

  async listSuspended(props: {
    providers: readonly string[];
    limit: number;
  }): Promise<{ provider: string; installationId: string }[]> {
    return [...this.owned.values()]
      .filter(
        ({ provider, suspended }) =>
          suspended && props.providers.includes(provider),
      )
      .toSorted((left, right) => left.updatedAt.localeCompare(right.updatedAt))
      .slice(0, props.limit)
      .map(({ provider, installationId }) => ({ provider, installationId }));
  }

  async removeInstallation(props: {
    provider: string;
    installationId: string;
  }): Promise<void> {
    this.owned.delete(`${props.provider}:${props.installationId}`);
  }

  private in(workspaceId: string): OwnedConnection[] {
    return [...this.owned.values()].filter(
      (connection) => this.workspaces.get(connection.id) === workspaceId,
    );
  }
}

export class InMemoryLinkedAccountRepository implements LinkedAccountRepository {
  readonly rows = new Map<string, StoredLinkedAccount>();

  async find(props: {
    userId: string;
    provider: string;
  }): Promise<StoredLinkedAccount | null> {
    return this.rows.get(`${props.userId}:${props.provider}`) ?? null;
  }

  async findOwner(props: {
    provider: string;
    externalId: string;
  }): Promise<string | null> {
    const row = [...this.rows.values()].find(
      (linked) =>
        linked.account.provider === props.provider &&
        linked.account.externalId === props.externalId,
    );
    return row?.userId ?? null;
  }

  async save(linked: StoredLinkedAccount): Promise<void> {
    this.rows.set(`${linked.userId}:${linked.account.provider}`, linked);
  }
}

export interface StoredDelivery extends WebhookDelivery {
  provider: string;
  dispatchPending: boolean;
  receivedAt: Date;
}

export class InMemoryWebhookDeliveryRepository implements WebhookDeliveryRepository {
  readonly deliveries: StoredDelivery[] = [];

  async record(props: {
    provider: string;
    delivery: WebhookDelivery;
    dispatchPending: boolean;
  }): Promise<{ duplicate: boolean }> {
    const duplicate = this.find(props.provider, props.delivery.deliveryId);
    if (duplicate === undefined) {
      this.deliveries.push({
        ...props.delivery,
        provider: props.provider,
        dispatchPending: props.dispatchPending,
        receivedAt: new Date(),
      });
    }
    return { duplicate: duplicate !== undefined };
  }

  async markDispatched(props: {
    provider: string;
    deliveryId: string;
  }): Promise<void> {
    const stored = this.find(props.provider, props.deliveryId);
    if (stored !== undefined) {
      stored.dispatchPending = false;
    }
  }

  async pendingDispatch(props: {
    receivedBefore: Date;
    limit: number;
  }): Promise<DispatchedDelivery[]> {
    return this.deliveries
      .filter(
        (stored) =>
          stored.dispatchPending && stored.receivedAt < props.receivedBefore,
      )
      .slice(0, props.limit)
      .map((stored) => ({
        provider: stored.provider,
        deliveryId: stored.deliveryId,
        event: stored.event,
        action: stored.action,
        installationId: stored.installationId,
        installationChange: stored.installationChange,
      }));
  }

  async deleteReceivedBefore(props: { cutoff: Date }): Promise<number> {
    const kept = this.deliveries.filter(
      (stored) => stored.receivedAt >= props.cutoff,
    );
    const deleted = this.deliveries.length - kept.length;
    this.deliveries.splice(0, this.deliveries.length, ...kept);
    return deleted;
  }

  private find(provider: string, deliveryId: string) {
    return this.deliveries.find(
      (stored) =>
        stored.provider === provider && stored.deliveryId === deliveryId,
    );
  }
}

export class InMemoryInstallRequestRepository implements InstallRequestRepository {
  /** Each person's requests in a workspace, keyed by `<workspace id>:<user id>:<provider>`. */
  readonly requests = new Map<string, InstallRequest[]>();

  async record(props: {
    workspaceId: string;
    userId: string;
    provider: string;
    accountExternalId: string;
  }): Promise<void> {
    const others = (await this.list(props)).filter(
      ({ accountExternalId }) => accountExternalId !== props.accountExternalId,
    );
    this.requests.set(InMemoryInstallRequestRepository.key(props), [
      ...others,
      {
        accountExternalId: props.accountExternalId,
        requestedAt: new Date().toISOString(),
      },
    ]);
  }

  async list(props: {
    workspaceId: string;
    userId: string;
    provider: string;
  }): Promise<InstallRequest[]> {
    return this.requests.get(InMemoryInstallRequestRepository.key(props)) ?? [];
  }

  async clear(props: {
    workspaceId: string;
    userId: string;
    provider: string;
    accountExternalIds: readonly string[];
  }): Promise<void> {
    const kept = (await this.list(props)).filter(
      ({ accountExternalId }) =>
        !props.accountExternalIds.includes(accountExternalId),
    );
    this.requests.set(InMemoryInstallRequestRepository.key(props), kept);
  }

  private static key(props: {
    workspaceId: string;
    userId: string;
    provider: string;
  }): string {
    return `${props.workspaceId}:${props.userId}:${props.provider}`;
  }
}
