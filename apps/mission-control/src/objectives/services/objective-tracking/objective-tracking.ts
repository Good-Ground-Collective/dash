import {
  followedWorkTrackerCapability,
  type IntegrationRegistry,
  taskTrackerCapability,
} from '@dash/integrations-core';

import {
  DrizzleRateLimitPauseRepository,
  type RateLimitPauseRepository,
} from '#src/connections/repositories/rate-limit-pauses/rate-limit-pause-repository.ts';
import type { JiraSiteVault } from '#src/connections/services/jira-site-vault/jira-site-vault.ts';
import type { ProjectsTokenVault } from '#src/connections/services/projects-token-vault/projects-token-vault.ts';
import { StoredFollows } from '#src/connections/services/stored-follows/stored-follows.ts';
import { DrizzleFieldMappingRepository } from '#src/objectives/repositories/field-mappings/field-mapping-repository.ts';
import { StoredFieldMappingResolver } from '#src/objectives/services/field-mapping-resolver/field-mapping-resolver.ts';
import type { Database } from '#src/platform/services/database/database.ts';
import { GithubConnectionTracker } from '#src/objectives/services/connection-tracker/github-connection-tracker.ts';
import { JiraConnectionTracker } from '#src/objectives/services/connection-tracker/jira-connection-tracker.ts';
import type { ProviderTracker } from '#src/objectives/services/objective-reconcile/objective-reconcile.ts';

/** How each provider's connections are read for objectives, and the pause a rate limit puts on a connection. */
export class ObjectiveTracking {
  readonly trackers: readonly ProviderTracker[];
  readonly pauses: RateLimitPauseRepository;

  constructor(props: {
    trackers: readonly ProviderTracker[];
    pauses: RateLimitPauseRepository;
  }) {
    this.trackers = props.trackers;
    this.pauses = props.pauses;
  }

  /** Wires GitHub's trackers from the integrations' task tracker, and Jira's from its followed-work tracker. Jira is left out while its tokens are off, which leaves every Jira site unread. */
  static on(props: {
    database: Database;
    integrations: { registry: IntegrationRegistry };
    vaults: {
      projectsTokens: Pick<ProjectsTokenVault, 'open'> | null;
      jiraSites: Pick<JiraSiteVault, 'open'> | null;
    };
  }): ObjectiveTracking {
    const { database, vaults } = props;
    const { registry } = props.integrations;
    const follows = new StoredFollows({ database });
    const jiraVault = vaults.jiraSites;
    const fieldMappings = new StoredFieldMappingResolver({
      fieldMappings: new DrizzleFieldMappingRepository({ database }),
    });

    const github = registry
      .offering(taskTrackerCapability)
      .map(({ integration, implementation }) => ({
        provider: integration.provider,
        tracker: new GithubConnectionTracker({
          tracker: implementation,
          projectsTokens: vaults.projectsTokens,
          projectFollows: follows.githubProjects,
          fieldMappings,
        }),
      }));
    const jira =
      jiraVault === null
        ? []
        : registry
            .offering(followedWorkTrackerCapability)
            .map(({ integration, implementation }) => ({
              provider: integration.provider,
              tracker: new JiraConnectionTracker({
                tracker: implementation,
                vault: jiraVault,
                follows: follows.jira,
                fieldMappings,
              }),
            }));

    return new ObjectiveTracking({
      trackers: [...github, ...jira],
      pauses: new DrizzleRateLimitPauseRepository({ database }),
    });
  }
}
