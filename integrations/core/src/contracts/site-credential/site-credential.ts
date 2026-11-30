import type { InspectedSiteAccount } from '#src/contracts/site-credential/site-credential-records.ts';

/**
 * Asks a provider's site who an email and API token act as, so Dash can check them before
 * storing them. `site` is whatever the person typed to name their site; the answer carries it
 * in its proper form. Rejects with `SiteNotFoundError` when no such site answers,
 * `SiteCredentialsRejectedError` when the site refuses the email and token,
 * `SiteAccessDeniedError` when the account may not use the product, and
 * `SiteUnavailableError` when the site gives no usable answer.
 */
export interface SiteCredentialInspector {
  inspect(props: {
    site: string;
    email: string;
    token: string;
  }): Promise<InspectedSiteAccount>;
}
