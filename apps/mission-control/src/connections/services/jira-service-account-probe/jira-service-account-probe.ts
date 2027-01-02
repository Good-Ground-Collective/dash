import {
  ClientCredentialsRefusedError,
  type ClientCredentials,
  type IntegrationRegistry,
  type ServiceAccountSignIn,
  serviceAccountSignInCapability,
  SignInAnswerUnexpectedError,
  SignInTimedOutError,
  SignInUnreachableError,
  SiteAccessDeniedError,
  SiteAccountNotFoundError,
  type SiteCloud,
  SiteCredentialsRejectedError,
  siteCredentialCapability,
  type SiteCredentialInspector,
  SiteNotFoundError,
  type SitePermissionReader,
  sitePermissionsCapability,
  SiteUnavailableError,
} from '@dash/integrations-core';
import { z } from 'zod';

import {
  JiraServiceAccountRefusedError,
  JiraServiceAccountUnavailableError,
} from '#src/connections/contracts/jira-service-accounts/jira-service-account-errors.ts';
import type { JiraServiceAccountCheck } from '#src/connections/repositories/jira-service-accounts/jira-service-account-repository.ts';
import type { JiraServiceAccountToken } from '#src/connections/services/jira-service-account-vault/jira-service-account-vault.ts';
import {
  type JiraSitePresence,
  TenantJiraSitePresence,
} from '#src/connections/services/jira-site-presence/jira-site-presence.ts';

const provider = 'jira';

export type JiraSiteNotFoundReading = 'refused' | { cloudId: string };

/**
 * Asks Atlassian about a service account. Every method throws `JiraServiceAccountRefusedError`
 * when Atlassian refuses the account, and `JiraServiceAccountUnavailableError` when it gives
 * no usable answer.
 */
export interface JiraServiceAccountProbe {
  locate(props: { site: string }): Promise<SiteCloud>;
  signIn(credentials: ClientCredentials): Promise<JiraServiceAccountToken>;
  /**
   * Who the login acts as on the site and what it may not do there. `notFound` says how to read
   * a site that is not found at the login's address, which an odd answer also looks like:
   * `refused`, or, with the cloud id the site had, refused only for a 404 while the site still
   * has that cloud id, and unavailable otherwise.
   */
  check(props: {
    site: string;
    baseUrl: string;
    accessToken: string;
    notFound: JiraSiteNotFoundReading;
  }): Promise<JiraServiceAccountCheck>;
  /**
   * Signs in and then checks the site with that login, as one answer on whether a kept account
   * works. A 404 at the login's address refuses the account while the site still has its cloud
   * id.
   */
  verify(
    account: ClientCredentials & {
      site: string;
      cloudId: string;
      baseUrl: string;
    },
  ): Promise<{
    token: JiraServiceAccountToken;
    checked: JiraServiceAccountCheck;
  }>;
}

const atlassianJiraServiceAccountProbePropsSchema = z.object({
  signIn: z.custom<ServiceAccountSignIn>(),
  inspector: z.custom<SiteCredentialInspector>(),
  permissions: z.custom<SitePermissionReader>(),
});

export class AtlassianJiraServiceAccountProbe implements JiraServiceAccountProbe {
  private readonly props: z.output<
    typeof atlassianJiraServiceAccountProbePropsSchema
  >;

  private readonly presence: JiraSitePresence;

  constructor(
    props: z.input<typeof atlassianJiraServiceAccountProbePropsSchema>,
  ) {
    this.props = atlassianJiraServiceAccountProbePropsSchema.parse(props);
    this.presence = new TenantJiraSitePresence({ signIn: this.props.signIn });
  }

  async locate(props: { site: string }): Promise<SiteCloud> {
    try {
      return await this.props.signIn.locate(props);
    } catch (error) {
      if (error instanceof SiteUnavailableError) {
        throw new JiraServiceAccountUnavailableError();
      }
      throw error;
    }
  }

  async signIn(
    credentials: ClientCredentials,
  ): Promise<JiraServiceAccountToken> {
    try {
      const grant = await this.props.signIn.signIn(credentials);
      return {
        accessToken: grant.accessToken,
        expiresAt: new Date(grant.expiresAt),
      };
    } catch (error) {
      if (error instanceof ClientCredentialsRefusedError) {
        throw new JiraServiceAccountRefusedError({
          reason: 'sign-in-refused',
        });
      }
      if (
        error instanceof SignInTimedOutError ||
        error instanceof SignInUnreachableError ||
        error instanceof SignInAnswerUnexpectedError
      ) {
        throw new JiraServiceAccountUnavailableError();
      }
      throw error;
    }
  }

  async check(props: {
    site: string;
    baseUrl: string;
    accessToken: string;
    notFound: JiraSiteNotFoundReading;
  }): Promise<JiraServiceAccountCheck> {
    const { notFound, ...login } = props;
    try {
      const account = await this.props.inspector.inspect(login);
      const missingPermissions = await this.props.permissions.missing(login);
      return {
        accountId: account.accountId,
        accountName: account.accountName,
        missingPermissions,
        checkedAt: new Date(),
      };
    } catch (error) {
      if (
        error instanceof SiteCredentialsRejectedError ||
        error instanceof SiteAccessDeniedError ||
        (error instanceof SiteNotFoundError &&
          (await this.lostAccess(error, { site: props.site, notFound })))
      ) {
        throw new JiraServiceAccountRefusedError({ reason: 'no-site-access' });
      }
      if (
        error instanceof SiteUnavailableError ||
        error instanceof SiteNotFoundError
      ) {
        throw new JiraServiceAccountUnavailableError();
      }
      throw error;
    }
  }

  async verify(
    account: ClientCredentials & {
      site: string;
      cloudId: string;
      baseUrl: string;
    },
  ): Promise<{
    token: JiraServiceAccountToken;
    checked: JiraServiceAccountCheck;
  }> {
    const { clientId, clientSecret, site, cloudId, baseUrl } = account;
    const token = await this.signIn({ clientId, clientSecret });
    const checked = await this.check({
      site,
      baseUrl,
      accessToken: token.accessToken,
      notFound: { cloudId },
    });
    return { token, checked };
  }

  private async lostAccess(
    error: SiteNotFoundError,
    asked: { site: string; notFound: JiraSiteNotFoundReading },
  ): Promise<boolean> {
    const { site, notFound } = asked;
    if (notFound === 'refused') {
      return true;
    }
    return (
      error instanceof SiteAccountNotFoundError &&
      this.presence.stands({ site, cloudId: notFound.cloudId })
    );
  }

  /** The probe over Jira's capabilities, or null when no provider offers all of them. */
  static offered(
    registry: IntegrationRegistry,
  ): AtlassianJiraServiceAccountProbe | null {
    const jira = registry
      .offering(serviceAccountSignInCapability)
      .find(({ integration }) => integration.provider === provider);
    const inspector = jira?.integration.capability(siteCredentialCapability);
    const permissions = jira?.integration.capability(sitePermissionsCapability);

    if (
      jira === undefined ||
      inspector === undefined ||
      permissions === undefined
    ) {
      return null;
    }
    return new AtlassianJiraServiceAccountProbe({
      signIn: jira.implementation,
      inspector,
      permissions,
    });
  }
}
