import type { InspectedSiteAccount } from '#src/contracts/site-credential/site-credential-records.ts';
import type { SiteLogin } from '#src/contracts/site-login/site-login.ts';

/**
 * Asks a provider's site who a login acts as, so Dash can check it before storing it. `site` is
 * whatever the person typed to name their site; the answer carries it in its proper form.
 * Rejects with `SiteNotFoundError` when no such site answers or an access token's address is
 * not the provider's, `SiteCredentialsRejectedError` when the site refuses the login or the
 * login is not one that can be sent, `SiteAccessDeniedError` when the account may not use the
 * product, and `SiteUnavailableError` when the site gives no usable answer. With an access
 * token the question goes to the login's own address, so the answer does not prove that the
 * address belongs to `site`.
 */
export interface SiteCredentialInspector {
  inspect(props: { site: string } & SiteLogin): Promise<InspectedSiteAccount>;
}
