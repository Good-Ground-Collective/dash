import type { SiteLogin } from '#src/contracts/site-login/site-login.ts';
import type { SitePermission } from '#src/contracts/site-permissions/site-permission-records.ts';

/**
 * Asks a provider's site what a login may do there. Each method rejects with
 * `SiteCredentialsRejectedError` when the site refuses the login, `SiteAccessDeniedError` when
 * the account may not use the product, and `SiteUnavailableError` when the site gives no usable
 * answer.
 */
export interface SitePermissionReader {
  /**
   * Which of the permissions Dash needs the login has in none of the site's projects. One the
   * account has in some project is not reported, even if others lack it.
   */
  missing(props: { site: string } & SiteLogin): Promise<SitePermission[]>;
  /** Whether the login has Jira's global ADMINISTER permission, which a project's administrator need not have. */
  administers(props: { site: string } & SiteLogin): Promise<boolean>;
}
