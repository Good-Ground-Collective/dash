import type { UserGrant } from '#src/contracts/connect-flow-records.ts';

/** The credentials of one OAuth app registered with a provider, and where the provider sends a person back to. */
export interface OauthApp {
  readonly clientId: string;
  readonly clientSecret: string;
  readonly redirectUri: string;
}

/** A person's grant, with the space-separated scopes the provider says it carries. */
export type ScopedUserGrant = UserGrant & { readonly scope: string };

/**
 * A provider's OAuth sign-in for one app. Exchanging and renewing reject with
 * `GrantRevokedError` when the provider refuses the login, `SignInTimedOutError` when its
 * answer takes too long, `SignInUnreachableError` when the request fails without an answer,
 * and `SignInAnswerUnexpectedError` for any other answer that is not a usable grant.
 */
export interface OauthSignIn {
  /** The address to send a person to. `codeChallenge` is a PKCE challenge made with the `S256` method. */
  authorizeUrl(props: {
    state: string;
    scopes: readonly string[];
    codeChallenge?: string;
  }): string;
  /**
   * A failed exchange is not retried. A refused one may also come from a redirect address or
   * PKCE verifier that does not match the authorization request, so limit how often a person
   * is sent to authorize again. The refresh token is null when the scopes asked for none.
   */
  exchangeCode(props: {
    code: string;
    codeVerifier?: string;
  }): Promise<ScopedUserGrant>;
  /** The grant carries a new refresh token that replaces the one given. */
  renewGrant(props: { refreshToken: string }): Promise<ScopedUserGrant>;
}
