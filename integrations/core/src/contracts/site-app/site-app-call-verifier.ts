import type { SiteAppCall } from '#src/contracts/site-app/site-app-records.ts';

/** Checks the calls a provider makes for one app that sites install. */
export interface SiteAppCallVerifier {
  /**
   * Checks that a call comes from the provider, for this app and its environment. Rejects with
   * `SiteAppCallRefusedError` when it doesn't, and with `SiteAppKeysUnreachableError` when the
   * provider's signing keys can't be had, so nothing is known about the call.
   */
  verifyCall(props: {
    headers: Readonly<Record<string, string | string[] | undefined>>;
  }): Promise<SiteAppCall>;
}
