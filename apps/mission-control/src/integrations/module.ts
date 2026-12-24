import {
  InMemoryIntegrationRegistry,
  InstallationNotFoundError,
  type IntegrationRegistry,
} from '@dash/integrations-core';
import {
  type GithubAppConfig,
  GithubAppTokenMinter,
  GithubInstallations,
  GithubIntegration,
} from '@dash/integrations-github';
import { JiraIntegration } from '@dash/integrations-jira';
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
    const installations = new GithubInstallations({
      ...app,
      request: this.request,
    });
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
        },
        repositories: repositories.map(({ fullName }) => fullName),
      };
    } catch (error) {
      if (error instanceof InstallationNotFoundError) {
        return null;
      }
      throw error;
    }
  }

  private tokenMinter(app: AgentGithubAppCredentials): GithubAppTokenMinter {
    return new GithubAppTokenMinter({
      appId: app.appId,
      slug: app.slug,
      privateKey: app.privateKey,
      request: this.request,
    });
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
}
