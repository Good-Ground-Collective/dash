import type { GuestDefaultBranchWatch } from '@dash/integrations-core';

import type {
  WatchOverride,
  WatchRule,
} from '#src/github-feed/contracts/watched-checks.ts';
import { WatchedCheckPolicy } from '#src/github-feed/services/watched-checks/watched-check-policy.ts';

/** Which default branches of a guest organization a person's watches ask to read. */
export class GuestDefaultBranchScope {
  /** Undefined when the person watches nothing in the organization, so no default branch is read. A rule counts only when it names no owner or names this organization's. */
  static of(props: {
    organization: string;
    rules: readonly WatchRule[];
    overrides: readonly WatchOverride[];
    failingRepositories: readonly string[];
  }): GuestDefaultBranchWatch | undefined {
    const owner = props.organization.toLowerCase();
    const inOrganization = (repository: string) =>
      repository.split('/')[0]?.toLowerCase() === owner;
    const patterns = props.rules
      .map(({ repository }) => repository)
      .filter((pattern) => !pattern.includes('/') || inOrganization(pattern));
    const watched = [
      ...new Set(
        props.overrides
          .filter(
            ({ mode, repository }) =>
              mode === 'watch' && inOrganization(repository),
          )
          .map(({ repository }) => repository),
      ),
    ];
    if (patterns.length === 0 && watched.length === 0) {
      return undefined;
    }

    return {
      covers:
        patterns.length === 0
          ? null
          : (repository) =>
              patterns.some((pattern) =>
                WatchedCheckPolicy.coversRepository({ pattern, repository }),
              ),
      watched,
      failing: props.failingRepositories.filter(inOrganization),
    };
  }
}
