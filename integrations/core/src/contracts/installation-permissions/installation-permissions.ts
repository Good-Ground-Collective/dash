import type {
  InstallationPermissions,
  InstallationPermissionsQuery,
} from '#src/contracts/installation-permissions/installation-permissions-records.ts';

/**
 * What the provider's app may do in one installation, read as the app itself. Rejects with
 * `InstallationNotFoundError` when the provider has no such installation, and with
 * `TrackerRateLimitedError` when the provider is limiting the app's calls.
 */
export interface InstallationPermissionsReader {
  read(query: InstallationPermissionsQuery): Promise<InstallationPermissions>;
}
