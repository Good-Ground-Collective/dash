import {
  InMemoryIntegrationRegistry,
  InstallationNotFoundError,
  type IntegrationRegistry,
  type OauthApp,
  type OauthSignIn,
  type SiteAppCallVerifier,
  type SiteAppEnvironment,
} from '@dash/integrations-core';
import {
  type GithubAppConfig,
  GithubAppTokenMinter,
  GithubInstallations,
  GithubIntegration,
} from '@dash/integrations-github';
import {
  AtlassianOauth,
  JiraIntegration,
  JiraSiteAppCallVerifier,
} from '@dash/integrations-jira';
import { request as octokitRequest } from '@octokit/request';

import type {
  AgentGithubAppCredentials,
  GithubAppCheck,
  GithubAppInstallationGrant,
  GithubAppMinter,
  GithubAppMinting,
} from '#src/agent-profiles/contracts/github-app-minting.ts';

/** Agents' own GitHub Apps, checked and minted for through the GitHub integration's token minter. */
class OctokitGithubAppMinting implements GithubAppMinting {
  private readonly request = octokitRequest.defaults({
    headers: { 'user-agent': 'dash-mission-control' },
  });

  /** One per installation, since each keeps the installation token it mints until it expires. */
  private readonly installations = new Map<
    string,
    { privateKey: string; installations: GithubInstallations }
  >();

  async verify(app: AgentGithubAppCredentials): Promise<GithubAppCheck> {
    const verdict = await this.tokenMinter(app).verify(app);
    if (verdict.ok) {
      return { ok: true, botLogin: verdict.botLogin };
    }
    return {
      ok: false,
      reason: verdict.reason,
      missing: verdict.reason === 'missing_permissions' ? verdict.missing : [],
    };
  }

  minterFor(app: AgentGithubAppCredentials): GithubAppMinter {
    const minter = this.tokenMinter(app);
    return { mint: () => minter.mint(app) };
  }

  async grantOf(
    app: AgentGithubAppCredentials,
  ): Promise<GithubAppInstallationGrant | null> {
    const installations = this.installationsFor(app);
    try {
      const { permissions, suspendedAt } = await installations.readAsApp(app);

      const suspended = suspendedAt !== null;
      const repositories = suspended
        ? []
        : await installations.listRepositories(app);

      return {
        suspended,
        permissions: {
          contents: OctokitGithubAppMinting.access(permissions.contents),
          pullRequests: OctokitGithubAppMinting.access(
            permissions.pullRequests,
          ),
          issues: OctokitGithubAppMinting.access(permissions.issues),
          organizationProjects: OctokitGithubAppMinting.access(
            permissions.organizationProjects,
          ),
        },
        repositories: repositories.map(({ fullName }) => fullName),
      };
    } catch (error) {
      this.installations.delete(OctokitGithubAppMinting.installationKey(app));
      if (error instanceof InstallationNotFoundError) {
        return null;
      }
      throw error;
    }
  }

  /** The one kept for these credentials, or a new one when any of them changed. */
  private installationsFor(
    app: AgentGithubAppCredentials,
  ): GithubInstallations {
    const key = OctokitGithubAppMinting.installationKey(app);
    const kept = this.installations.get(key);
    if (kept?.privateKey === app.privateKey) {
      return kept.installations;
    }

    const installations = new GithubInstallations({
      ...app,
      request: this.request,
    });
    this.installations.set(key, {
      privateKey: app.privateKey,
      installations,
    });
    return installations;
  }

  private tokenMinter(app: AgentGithubAppCredentials): GithubAppTokenMinter {
    return new GithubAppTokenMinter({
      appId: app.appId,
      slug: app.slug,
      privateKey: app.privateKey,
      request: this.request,
    });
  }

  private static installationKey(app: AgentGithubAppCredentials): string {
    return `${app.appId}:${app.installationId}`;
  }

  /** GitHub's `admin` level includes writing. */
  private static access(
    level: 'read' | 'write' | 'admin' | undefined,
  ): 'read' | 'write' | null {
    if (level === undefined) {
      return null;
    }
    return level === 'read' ? 'read' : 'write';
  }
}

/**
 * The one place Mission Control names provider packages. Other modules take the registry
 * and reach providers only through capabilities.
 */
export class IntegrationsModule {
  readonly registry: IntegrationRegistry;
  /** Speaks to GitHub as an agent's own App rather than the registered one. */
  readonly githubAppMinting: GithubAppMinting = new OctokitGithubAppMinting();

  constructor(props: {
    /** The registered GitHub App. Without it, GitHub offers no connect flow. */
    githubApp: GithubAppConfig | null;
  }) {
    this.registry = new InMemoryIntegrationRegistry({
      integrations: [
        new GithubIntegration({
          id: 'github',
          app: props.githubApp ?? undefined,
        }),
        new JiraIntegration({ id: 'jira' }),
      ],
    });
  }

  /** Atlassian's sign-in for one app. The caller brings the app's credentials, so the module is built without any. */
  atlassianSignIn(app: OauthApp): OauthSignIn {
    return new AtlassianOauth(app);
  }

  /** The check on Atlassian's calls for one Forge app on Jira sites. The caller brings the app's id and environment. */
  atlassianSiteAppCallVerifier(app: {
    appId: string;
    environment: SiteAppEnvironment;
  }): SiteAppCallVerifier {
    return new JiraSiteAppCallVerifier(app);
  }
}
