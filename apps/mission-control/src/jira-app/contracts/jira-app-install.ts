import type { SiteAppCall, SitePermission } from '@dash/integrations-core';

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
  /** What the app may do in none of the site's projects, null until its login was checked. */
  readonly missingPermissions: SitePermission[] | null;
  /** When the permissions were last read, by Dash's clock. */
  readonly checkedAt: Date | null;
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

/** Why an install is out of use. */
export type JiraAppRemoval = 'uninstalled' | 'refused';

/** A site's install, as the rest of Dash may see it. */
export interface JiraAppSiteInstall {
  readonly installationId: string;
  readonly baseUrl: string;
  readonly removal: JiraAppRemoval | null;
  readonly missingPermissions: SitePermission[] | null;
  readonly checkedAt: Date | null;
  /** Null when no login is kept or it no longer opens. */
  readonly login: { accessToken: string; expiresAt: Date } | null;
}
