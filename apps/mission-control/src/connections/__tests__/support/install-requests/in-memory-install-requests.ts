import type {
  InstallRequest,
  InstallRequestRepository,
} from '#src/connections/repositories/install-requests/install-request-repository.ts';

export class InMemoryInstallRequests implements InstallRequestRepository {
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
    this.requests.set(InMemoryInstallRequests.key(props), [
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
    return this.requests.get(InMemoryInstallRequests.key(props)) ?? [];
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
    this.requests.set(InMemoryInstallRequests.key(props), kept);
  }

  private static key(props: {
    workspaceId: string;
    userId: string;
    provider: string;
  }): string {
    return `${props.workspaceId}:${props.userId}:${props.provider}`;
  }
}
