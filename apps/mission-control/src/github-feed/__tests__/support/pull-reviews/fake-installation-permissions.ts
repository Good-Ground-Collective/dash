import type {
  InstallationPermissions,
  InstallationPermissionsQuery,
  InstallationPermissionsReader,
} from '@dash/integrations-core';

/** An installation permissions reader that answers every query with set permissions, or fails, and records each query. */
export class FakeInstallationPermissions implements InstallationPermissionsReader {
  readonly queries: InstallationPermissionsQuery[] = [];
  permissions: InstallationPermissions = {
    pullRequests: 'write',
    issues: 'write',
    organizationProjects: 'write',
  };
  failure: Error | null = null;
  private gate: Promise<void> = Promise.resolve();

  /** Keeps later reads pending, answering with the levels set when asked, until released. */
  hold(): () => void {
    const { promise, resolve } = Promise.withResolvers<void>();
    this.gate = promise;
    return resolve;
  }

  grantPullRequests(level: InstallationPermissions['pullRequests']): void {
    this.permissions = { ...this.permissions, pullRequests: level };
  }

  async read(
    query: InstallationPermissionsQuery,
  ): Promise<InstallationPermissions> {
    this.queries.push(query);
    const answer = this.permissions;
    await this.gate;
    if (this.failure !== null) {
      throw this.failure;
    }
    return answer;
  }
}
