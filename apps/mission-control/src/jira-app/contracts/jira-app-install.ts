import type { SiteAppCall } from '@dash/integrations-core';

/** The app's login as it is kept: sealed, with when it expires. */
export interface SealedJiraAppLogin {
  readonly sealed: string;
  readonly expiresAt: Date;
}

/** One install of the Dash app on a Jira site. Its times are Atlassian's, but for a removal a refused login brought. */
export interface JiraAppInstall {
  readonly installationId: string;
  readonly cloudId: string;
  readonly site: string;
  readonly baseUrl: string;
  readonly environment: SiteAppCall['environment'];
  readonly appVersion: string;
  /** The app's own Jira account, null until Jira has named it. */
  readonly accountId: string | null;
  readonly sealedLogin: string | null;
  /** Kept after a refused login, so the same one can't bring the install back. */
  readonly loginExpiresAt: Date | null;
  readonly installedAt: Date;
  readonly lastCallAt: Date;
  readonly removedAt: Date | null;
}

/** A verified call, with its login sealed. */
export type JiraAppInstallCall = Omit<SiteAppCall, 'login'> & {
  readonly login: SealedJiraAppLogin | null;
};
