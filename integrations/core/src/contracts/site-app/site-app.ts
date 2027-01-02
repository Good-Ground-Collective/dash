import type { SiteAppCall } from '#src/contracts/site-app/site-app-records.ts';

/** A provider's side of one app that sites install. */
export interface SiteApp {
  /**
   * Checks that a call comes from the provider, for this app and its environment. Rejects with
   * `SiteAppCallRefusedError` when it doesn't, and with `SiteAppKeysUnreachableError` when the
   * provider's signing keys can't be had, so nothing is known about the call.
   */
  verifyCall(props: {
    headers: Readonly<Record<string, string | string[] | undefined>>;
  }): Promise<SiteAppCall>;

  /**
   * The account a login acts as. Rejects with `SiteAppLoginRefusedError` when the site refuses
   * the login, and with `SiteAppSiteUnansweredError` when the site gives no usable answer.
   */
  accountOf(props: {
    baseUrl: string;
    token: string;
  }): Promise<{ accountId: string }>;
}
