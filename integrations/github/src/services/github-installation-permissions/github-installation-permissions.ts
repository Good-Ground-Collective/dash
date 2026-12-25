import {
  type InstallationPermissions,
  type InstallationPermissionsQuery,
  installationPermissionsQuerySchema,
  type InstallationPermissionsReader,
  type PermissionLevel,
  TrackerRateLimitedError,
} from '@dash/integrations-core';

import { GithubRateLimitSignal } from '#src/services/github-graphql/github-rate-limit-signal.ts';
import type { GithubInstallations } from '#src/services/github-installations/github-installations.ts';

/**
 * What the App may do in an installation, from the `permissions` of the installation record
 * read as the App. GitHub's `admin` level includes writing. A 404 on the record is
 * `InstallationNotFoundError`, and a rate limit is `TrackerRateLimitedError`.
 */
export class GithubInstallationPermissions implements InstallationPermissionsReader {
  private readonly installations: GithubInstallations;

  constructor(props: { installations: GithubInstallations }) {
    this.installations = props.installations;
  }

  async read(
    query: InstallationPermissionsQuery,
  ): Promise<InstallationPermissions> {
    const parsed = installationPermissionsQuerySchema.parse(query);

    try {
      const { permissions } = await this.installations.readAsApp(parsed);
      return {
        pullRequests: GithubInstallationPermissions.level(
          permissions.pullRequests,
        ),
        issues: GithubInstallationPermissions.level(permissions.issues),
        organizationProjects: GithubInstallationPermissions.level(
          permissions.organizationProjects,
        ),
      };
    } catch (error) {
      const resetAt = GithubRateLimitSignal.fromHttpError({
        thrown: error,
        now: new Date(),
      });
      if (resetAt !== null) {
        throw new TrackerRateLimitedError({
          provider: 'github',
          resetAt,
          cause: error,
        });
      }
      throw error;
    }
  }

  private static level(
    granted: 'read' | 'write' | 'admin' | undefined,
  ): PermissionLevel {
    if (granted === undefined) {
      return 'none';
    }
    return granted === 'read' ? 'read' : 'write';
  }
}
