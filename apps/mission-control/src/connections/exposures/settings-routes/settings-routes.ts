import {
  type IntegrationRegistry,
  projectsTokenCapability,
} from '@dash/integrations-core';

import type { GithubProjectFollowing } from '#src/connections/contracts/github-project-following.ts';
import type { JiraFollowing } from '#src/connections/contracts/jira-following.ts';
import type { ConnectionAccess } from '#src/connections/services/connection-access/connection-access.ts';
import type { ConnectListener } from '#src/connections/contracts/connect-listener.ts';
import { GithubGuestRoutes } from '#src/connections/exposures/github-guest-routes/github-guest-routes.ts';
import { GithubProjectFollowRoutes } from '#src/connections/exposures/github-project-follow-routes/github-project-follow-routes.ts';
import { JiraFollowRoutes } from '#src/connections/exposures/jira-follow-routes/jira-follow-routes.ts';
import { JiraServiceAccountRoutes } from '#src/connections/exposures/jira-service-account-routes/jira-service-account-routes.ts';
import { JiraSiteRoutes } from '#src/connections/exposures/jira-site-routes/jira-site-routes.ts';
import { JiraSiteWebhookRoutes } from '#src/connections/exposures/jira-site-webhook-routes/jira-site-webhook-routes.ts';
import { ProjectsTokenRoutes } from '#src/connections/exposures/projects-token-routes/projects-token-routes.ts';
import type { ConnectionRepository } from '#src/connections/repositories/connections/connection-repository.ts';
import type { GithubGuestThrottle } from '#src/connections/services/github-guest-throttle/github-guest-throttle.ts';
import type { GithubGuestVault } from '#src/connections/services/github-guest-vault/github-guest-vault.ts';
import type { JiraServiceAccountVault } from '#src/connections/services/jira-service-account-vault/jira-service-account-vault.ts';
import type { JiraSiteThrottle } from '#src/connections/services/jira-site-throttle/jira-site-throttle.ts';
import type { JiraSiteVault } from '#src/connections/services/jira-site-vault/jira-site-vault.ts';
import type { JiraWebhookVault } from '#src/connections/services/jira-webhook-vault/jira-webhook-vault.ts';
import type { ProjectsTokenThrottle } from '#src/connections/services/projects-token-throttle/projects-token-throttle.ts';
import type { ProjectsTokenVault } from '#src/connections/services/projects-token-vault/projects-token-vault.ts';
import { VaultedProjectsTokens } from '#src/connections/services/projects-tokens/projects-tokens.ts';

/**
 * The routes a person uses to set up how Dash reads their workspace's connections: a personal
 * Projects token, GitHub guest tokens, Jira sites with their webhooks, service accounts and what is
 * followed on them, and the GitHub Projects followed.
 */
export type SettingsRoute =
  | GithubGuestRoutes
  | GithubProjectFollowRoutes
  | JiraFollowRoutes
  | JiraServiceAccountRoutes
  | JiraSiteRoutes
  | JiraSiteWebhookRoutes
  | ProjectsTokenRoutes;

export interface SettingsRoutesProps {
  registry: IntegrationRegistry;
  access: ConnectionAccess;
  connections: ConnectionRepository;
  projectsTokenVault: ProjectsTokenVault | null;
  projectsTokenThrottle: ProjectsTokenThrottle;
  jiraSiteVault: JiraSiteVault | null;
  jiraSiteThrottle: JiraSiteThrottle;
  jiraServiceAccountVault: JiraServiceAccountVault | null;
  jiraWebhookVault: JiraWebhookVault | null;
  baseUrl: string;
  jiraFollowing: JiraFollowing | null;
  githubProjectFollowing: GithubProjectFollowing | null;
  githubGuestVault: GithubGuestVault | null;
  githubGuestThrottle: GithubGuestThrottle;
  listeners: readonly ConnectListener[];
}

/** Builds the settings routes whose storage, vault or provider is available; the others stay off. */
export class SettingsRoutes {
  static offered(props: SettingsRoutesProps): SettingsRoute[] {
    return [
      SettingsRoutes.projectsTokenRoutes(props),
      GithubProjectFollowRoutes.offered({
        registry: props.registry,
        connections: props.connections,
        following: props.githubProjectFollowing,
        projectsTokens: props.projectsTokenVault,
        access: props.access,
      }),
      JiraSiteRoutes.offered({
        registry: props.registry,
        vault: props.jiraSiteVault,
        throttle: props.jiraSiteThrottle,
        access: props.access,
      }),
      JiraServiceAccountRoutes.offered({
        registry: props.registry,
        sites: props.jiraSiteVault,
        vault: props.jiraServiceAccountVault,
        access: props.access,
      }),
      JiraSiteWebhookRoutes.offered({
        registry: props.registry,
        vault: props.jiraSiteVault,
        webhooks: props.jiraWebhookVault,
        throttle: props.jiraSiteThrottle,
        access: props.access,
        baseUrl: props.baseUrl,
      }),
      GithubGuestRoutes.offered({
        registry: props.registry,
        vault: props.githubGuestVault,
        throttle: props.githubGuestThrottle,
        access: props.access,
        listeners: props.listeners,
      }),
      JiraFollowRoutes.offered({
        registry: props.registry,
        vault: props.jiraSiteVault,
        following: props.jiraFollowing,
        access: props.access,
      }),
    ].filter((route) => route !== null);
  }

  private static projectsTokenRoutes(
    props: SettingsRoutesProps,
  ): ProjectsTokenRoutes | null {
    if (props.projectsTokenVault === null) {
      return null;
    }
    return new ProjectsTokenRoutes({
      tokens: new VaultedProjectsTokens({
        connections: props.connections,
        vault: props.projectsTokenVault,
        inspectors: new Map(
          props.registry
            .offering(projectsTokenCapability)
            .map(({ integration, implementation }) => [
              integration.provider,
              implementation,
            ]),
        ),
        throttle: props.projectsTokenThrottle,
      }),
      access: props.access,
    });
  }
}
