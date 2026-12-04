import type {
  InstallationPermissions,
  InstallationPermissionsQuery,
  InstallationPermissionsReader,
} from '@dash/integrations-core';

/** An installation permissions reader that answers every query with set permissions, or fails, and records each query. */
export class FakeInstallationPermissions implements InstallationPermissionsReader {
  readonly queries: InstallationPermissionsQuery[] = [];
  permissions: InstallationPermissions = { pullRequests: 'write' };
  failure: Error | null = null;

  async read(
    query: InstallationPermissionsQuery,
  ): Promise<InstallationPermissions> {
    this.queries.push(query);
    await Promise.resolve();
    if (this.failure !== null) {
      throw this.failure;
    }
    return this.permissions;
  }
}
