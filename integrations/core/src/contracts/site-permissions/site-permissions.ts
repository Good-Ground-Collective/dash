import type { SiteLogin } from '#src/contracts/site-login/site-login.ts';
import type { SitePermission } from '#src/contracts/site-permissions/site-permission-records.ts';

/**
 * Asks a provider's site which of the permissions Dash needs a login has in none of the site's
 * projects. One the account has in some project is not reported, even if others lack it.
 * Rejects with `SiteCredentialsRejectedError` when the site refuses the login,
 * `SiteAccessDeniedError` when the account may not use the product, and `SiteUnavailableError`
 * when the site gives no usable answer.
 */
export interface SitePermissionReader {
  missing(props: { site: string } & SiteLogin): Promise<SitePermission[]>;
}
