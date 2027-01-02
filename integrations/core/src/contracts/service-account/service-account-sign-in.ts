import type {
  ClientCredentials,
  ServiceAccountGrant,
  SiteCloud,
} from '#src/contracts/service-account/service-account-records.ts';

/**
 * Signs in to a provider as a service account, with the account's own client id and secret and
 * no person involved.
 */
export interface ServiceAccountSignIn {
  /**
   * Where a service account's access token is used for `site`. Rejects with
   * `SiteUnavailableError` when the site gives no usable answer.
   */
  locate(props: { site: string }): Promise<SiteCloud>;
  /**
   * A fresh access token. Rejects with `ClientCredentialsRefusedError` when the provider refuses
   * the client id and secret, `SignInTimedOutError` when its answer takes too long,
   * `SignInUnreachableError` when the request fails without an answer, and
   * `SignInAnswerUnexpectedError` for any other answer that is not a usable grant.
   */
  signIn(props: ClientCredentials): Promise<ServiceAccountGrant>;
}
