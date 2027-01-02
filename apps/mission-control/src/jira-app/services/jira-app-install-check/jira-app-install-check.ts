import {
  type ServiceAccountSignIn,
  SiteAccessDeniedError,
  SiteAccountNotFoundError,
  type SiteCredentialInspector,
  SiteCredentialsRejectedError,
  type SiteLogin,
  SiteNotFoundError,
  type SitePermissionReader,
  SiteUnavailableError,
} from '@dash/integrations-core';
import { z } from 'zod';

import {
  type JiraSitePresence,
  TenantJiraSitePresence,
} from '#src/connections/services/jira-site-presence/jira-site-presence.ts';
import type { JiraAppInstall } from '#src/jira-app/contracts/jira-app-install.ts';
import type { JiraAppInstallRules } from '#src/jira-app/definitions/jira-app-install-rules/jira-app-install-rules.ts';
import type { JiraAppInstallRepository } from '#src/jira-app/repositories/jira-app-installs/jira-app-install-repository.ts';
import type { JiraAppLoginSeal } from '#src/jira-app/services/jira-app-login-seal/jira-app-login-seal.ts';

/** How one check ended. `settling` is a refusal too soon after the install to count. */
export type JiraAppCheckOutcome =
  'saved' | 'noLogin' | 'refused' | 'settling' | 'unanswered';

/** Asks Jira about an install's login: which account it is, and what it may not do. */
export interface JiraAppInstallCheck {
  check(installationId: string): Promise<JiraAppCheckOutcome>;
}

const atlassianJiraAppInstallCheckPropsSchema = z.object({
  installs: z.custom<JiraAppInstallRepository>(),
  inspector: z.custom<SiteCredentialInspector>(),
  permissions: z.custom<SitePermissionReader>(),
  signIn: z.custom<Pick<ServiceAccountSignIn, 'locate'>>(),
  seal: z.custom<JiraAppLoginSeal>(),
  rules: z.custom<JiraAppInstallRules>(),
});

/**
 * A refused login, or a 404 for the account while the site still has the install's cloud id,
 * removes the install under the rules for a refusal. A site that is not found or gives no
 * usable answer leaves the install as it is. An account Jira names is kept even when Jira gives
 * no usable answer about its permissions. The inspector's errors can carry a cause, so none of
 * them leaves `check`.
 */
export class AtlassianJiraAppInstallCheck implements JiraAppInstallCheck {
  private readonly props: z.output<
    typeof atlassianJiraAppInstallCheckPropsSchema
  >;

  private readonly presence: JiraSitePresence;

  constructor(props: z.input<typeof atlassianJiraAppInstallCheckPropsSchema>) {
    this.props = atlassianJiraAppInstallCheckPropsSchema.parse(props);
    this.presence = new TenantJiraSitePresence({ signIn: this.props.signIn });
  }

  async check(installationId: string): Promise<JiraAppCheckOutcome> {
    const install = await this.props.installs.find(installationId);
    if (
      !install?.sealedLogin ||
      !install.loginExpiresAt ||
      install.loginExpiresAt <= new Date()
    ) {
      return 'noLogin';
    }
    const token = this.props.seal.open({
      installationId,
      sealed: install.sealedLogin,
    });
    if (token === null) {
      return 'noLogin';
    }

    const login = {
      site: install.site,
      baseUrl: install.baseUrl,
      accessToken: token,
    };
    try {
      const { accountId } = await this.props.inspector.inspect(login);
      const checked = await this.permissionsOf(login);
      await this.props.installs.saveAccount({
        installationId,
        accountId,
        ...(checked && { checked }),
      });
      return 'saved';
    } catch (error) {
      if (
        error instanceof SiteCredentialsRejectedError ||
        error instanceof SiteAccessDeniedError ||
        (error instanceof SiteAccountNotFoundError &&
          (await this.presence.stands(install)))
      ) {
        return this.refused(install, install.loginExpiresAt);
      }
      if (
        error instanceof SiteNotFoundError ||
        error instanceof SiteUnavailableError
      ) {
        return 'unanswered';
      }
      throw error;
    }
  }

  /** Null when Jira gives no usable answer. */
  private async permissionsOf(login: { site: string } & SiteLogin) {
    try {
      const missingPermissions = await this.props.permissions.missing(login);
      return { missingPermissions, checkedAt: new Date() };
    } catch (error) {
      if (error instanceof SiteUnavailableError) {
        return null;
      }
      throw error;
    }
  }

  private async refused(
    asked: JiraAppInstall,
    loginExpiresAt: Date,
  ): Promise<JiraAppCheckOutcome> {
    const at = new Date();
    if (this.props.rules.isSettling(asked, at)) {
      return 'settling';
    }
    await this.props.installs.change(asked.installationId, (stored) =>
      this.props.rules.afterRefusal(stored, { loginExpiresAt, at }),
    );
    return 'refused';
  }
}
