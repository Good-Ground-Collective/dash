import {
  type IntegrationRegistry,
  projectsTokenCapability,
} from '@dash/integrations-core';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import type { GithubProjectFollowing } from '#src/connections/contracts/github-project-following.ts';
import type { JiraFollowing } from '#src/connections/contracts/jira-following.ts';
import type { ConnectionAccess } from '#src/connections/services/connection-access/connection-access.ts';
import type { ConnectListener } from '#src/connections/contracts/connect-listener.ts';
import { GithubGuestRoutes } from '#src/connections/exposures/github-guest-routes/github-guest-routes.ts';
import { GithubProjectFollowRoutes } from '#src/connections/exposures/github-project-follow-routes/github-project-follow-routes.ts';
import { JiraFollowRoutes } from '#src/connections/exposures/jira-follow-routes/jira-follow-routes.ts';
import { JiraSiteRoutes } from '#src/connections/exposures/jira-site-routes/jira-site-routes.ts';
import { ProjectsTokenRoutes } from '#src/connections/exposures/projects-token-routes/projects-token-routes.ts';
import type { ConnectionRepository } from '#src/connections/repositories/connections/connection-repository.ts';
import type { GithubGuestThrottle } from '#src/connections/services/github-guest-throttle/github-guest-throttle.ts';
import type { GithubGuestVault } from '#src/connections/services/github-guest-vault/github-guest-vault.ts';
import type { JiraSiteThrottle } from '#src/connections/services/jira-site-throttle/jira-site-throttle.ts';
import type { JiraSiteVault } from '#src/connections/services/jira-site-vault/jira-site-vault.ts';
import type { ProjectsTokenThrottle } from '#src/connections/services/projects-token-throttle/projects-token-throttle.ts';
import type { ProjectsTokenVault } from '#src/connections/services/projects-token-vault/projects-token-vault.ts';
import { VaultedProjectsTokens } from '#src/connections/services/projects-tokens/projects-tokens.ts';

/** The routes a person uses to set up how Dash reads their connections: a personal Projects token, GitHub guest tokens, Jira sites and what is followed on them, and the GitHub Projects followed. */
export type SettingsRoute =
  | GithubGuestRoutes
  | GithubProjectFollowRoutes
  | JiraFollowRoutes
  | JiraSiteRoutes
  | ProjectsTokenRoutes;

export interface SettingsRoutesProps {
  registry: IntegrationRegistry;
  identity: Pick<Identity, 'session'>;
  access: ConnectionAccess;
  connections: ConnectionRepository;
  projectsTokenVault: ProjectsTokenVault | null;
  projectsTokenThrottle: ProjectsTokenThrottle;
  jiraSiteVault: JiraSiteVault | null;
  jiraSiteThrottle: JiraSiteThrottle;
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
        identity: props.identity,
        access: props.access,
      }),
      GithubGuestRoutes.offered({
        registry: props.registry,
        vault: props.githubGuestVault,
        throttle: props.githubGuestThrottle,
        identity: props.identity,
        access: props.access,
        listeners: props.listeners,
      }),
      JiraFollowRoutes.offered({
        registry: props.registry,
        vault: props.jiraSiteVault,
        following: props.jiraFollowing,
        identity: props.identity,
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
