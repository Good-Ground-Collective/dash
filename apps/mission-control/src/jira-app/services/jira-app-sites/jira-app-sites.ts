import type { SiteAppEnvironment } from '@dash/integrations-core';
import { z } from 'zod';

import type {
  JiraAppInstall,
  JiraAppSiteInstall,
} from '#src/jira-app/contracts/jira-app-install.ts';
import type { JiraAppInstallRules } from '#src/jira-app/definitions/jira-app-install-rules/jira-app-install-rules.ts';
import type { JiraAppInstallRepository } from '#src/jira-app/repositories/jira-app-installs/jira-app-install-repository.ts';
import type { JiraAppInstallCheck } from '#src/jira-app/services/jira-app-install-check/jira-app-install-check.ts';
import type { JiraAppLoginSeal } from '#src/jira-app/services/jira-app-login-seal/jira-app-login-seal.ts';

/** The Dash app's installs, by the Jira site they are on. */
export interface JiraAppSites {
  /**
   * The site's install in the configured app environment, with that cloud id unless null: the
   * newest of those in use, else the newest removed one.
   */
  find(props: {
    site: string;
    cloudId: string | null;
  }): Promise<JiraAppSiteInstall | null>;
  /** Asks Jira about the install's login once, and keeps what it learns. */
  check(installationId: string): Promise<void>;
}

const installedJiraAppSitesPropsSchema = z.object({
  installs: z.custom<JiraAppInstallRepository>(),
  environment: z.custom<SiteAppEnvironment>(),
  rules: z.custom<JiraAppInstallRules>(),
  seal: z.custom<JiraAppLoginSeal>(),
  installCheck: z.custom<JiraAppInstallCheck>(),
});

export class InstalledJiraAppSites implements JiraAppSites {
  private readonly props: z.output<typeof installedJiraAppSitesPropsSchema>;

  constructor(props: z.input<typeof installedJiraAppSitesPropsSchema>) {
    this.props = installedJiraAppSitesPropsSchema.parse(props);
  }

  async find(props: {
    site: string;
    cloudId: string | null;
  }): Promise<JiraAppSiteInstall | null> {
    const install = await this.props.installs.findForSite({
      ...props,
      environment: this.props.environment,
    });
    if (install === null) {
      return null;
    }
    const { installationId, baseUrl, missingPermissions, checkedAt } = install;
    return {
      installationId,
      baseUrl,
      missingPermissions,
      checkedAt,
      removal: this.props.rules.removal(install),
      login: this.loginOf(install),
    };
  }

  async check(installationId: string): Promise<void> {
    await this.props.installCheck.check(installationId);
  }

  private loginOf(install: JiraAppInstall): JiraAppSiteInstall['login'] {
    const { installationId, sealedLogin, loginExpiresAt } = install;
    if (sealedLogin === null || loginExpiresAt === null) {
      return null;
    }
    const accessToken = this.props.seal.open({
      installationId,
      sealed: sealedLogin,
    });
    return accessToken === null
      ? null
      : { accessToken, expiresAt: loginExpiresAt };
  }
}
